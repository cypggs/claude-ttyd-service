const express = require('express');
const { v4: uuidv4 } = require('uuid');
const Docker = require('dockerode');
const { body, validationResult } = require('express-validator');
const { executeQuery, executeTransaction } = require('../config/database');
const { setCache, getCache, deleteCache } = require('../config/redis');
const { authenticateToken, checkBalance } = require('../middleware/auth');
const { logger } = require('../utils/logger');

const router = express.Router();
const docker = new Docker();

// 获取可用端口
async function getAvailablePort() {
    const basePort = parseInt(process.env.TTYD_BASE_PORT) || 7681;
    const maxPort = basePort + 1000;

    for (let port = basePort; port < maxPort; port++) {
        const sessions = await executeQuery(
            'SELECT id FROM sessions WHERE ttyd_port = ? AND status = "active"',
            [port]
        );

        if (sessions.length === 0) {
            return port;
        }
    }

    throw new Error('没有可用的端口');
}

// 创建新会话
router.post('/create', [
    authenticateToken,
    checkBalance(parseFloat(process.env.PRICING_PER_MINUTE) || 0.15),
    body('claude_api_key').optional().isLength({ min: 20 })
], async (req, res) => {
    try {
        const errors = validationResult(req);
        if (!errors.isEmpty()) {
            return res.status(400).json({ error: '输入数据不合法' });
        }

        const userId = req.user.userId;
        const { claude_api_key } = req.body;

        // 检查用户当前活跃会话数
        const activeSessions = await executeQuery(
            'SELECT COUNT(*) as count FROM sessions WHERE user_id = ? AND status = "active"',
            [userId]
        );

        const maxConcurrentSessions = parseInt(process.env.MAX_CONCURRENT_SESSIONS) || 50;
        if (activeSessions[0].count >= maxConcurrentSessions) {
            return res.status(429).json({ error: '活跃会话数已达上限' });
        }

        // 获取可用端口
        const ttydPort = await getAvailablePort();
        const sessionId = uuidv4();

        // 获取用户的Claude API配置
        let userApiKey = claude_api_key;
        let userBaseUrl = null;

        if (!userApiKey) {
            const userInfo = await executeQuery(
                'SELECT claude_api_key, anthropic_base_url FROM users WHERE id = ?',
                [userId]
            );
            userApiKey = userInfo[0]?.claude_api_key;
            userBaseUrl = userInfo[0]?.anthropic_base_url;
        }

        if (!userApiKey) {
            return res.status(400).json({ error: 'Claude API Key未配置' });
        }

        // 创建Docker容器
        const containerConfig = {
            Image: 'claude_ttyd_base:latest',
            name: `claude_ttyd_${sessionId}`,
            Env: [
                `CLAUDE_API_KEY=${userApiKey}`,
                `ANTHROPIC_BASE_URL=${userBaseUrl || process.env.ANTHROPIC_BASE_URL || 'https://api.anthropic.com'}`,
                `SESSION_ID=${sessionId}`,
                `TTYD_USERNAME=user_${userId}`,
                `TTYD_PASSWORD=${sessionId.substring(0, 16)}`
            ],
            ExposedPorts: {
                '7681/tcp': {}
            },
            HostConfig: {
                PortBindings: {
                    '7681/tcp': [{ HostPort: ttydPort.toString() }]
                },
                Memory: 1024 * 1024 * 1024, // 1GB
                CpuShares: 512,
                NetworkMode: 'claude_network',
                AutoRemove: false,
                RestartPolicy: {
                    Name: 'no'
                }
            },
            NetworkingConfig: {
                EndpointsConfig: {
                    claude_network: {}
                }
            }
        };

        const container = await docker.createContainer(containerConfig);
        await container.start();

        // 记录会话到数据库
        await executeQuery(
            `INSERT INTO sessions (id, user_id, container_id, ttyd_port, start_time, status)
             VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP, 'active')`,
            [sessionId, userId, container.id, ttydPort]
        );

        // 缓存会话信息
        await setCache(`session:${sessionId}`, {
            id: sessionId,
            userId: userId,
            containerId: container.id,
            ttydPort: ttydPort,
            startTime: new Date(),
            status: 'active'
        }, 7200); // 2小时缓存

        logger.info('新会话创建成功', {
            sessionId,
            userId,
            containerId: container.id,
            ttydPort
        });

        res.status(201).json({
            message: '会话创建成功',
            session: {
                id: sessionId,
                ttyd_url: `${process.env.DOMAIN}:${ttydPort}`,
                web_url: `https://${process.env.DOMAIN}/terminal/${sessionId}`,
                start_time: new Date(),
                status: 'active'
            }
        });

    } catch (error) {
        logger.error('会话创建失败:', error);
        res.status(500).json({ error: '会话创建失败: ' + error.message });
    }
});

// 获取会话列表
router.get('/list', authenticateToken, async (req, res) => {
    try {
        const sessions = await executeQuery(
            `SELECT id, start_time, end_time, status, cost, ttyd_port
             FROM sessions
             WHERE user_id = ?
             ORDER BY start_time DESC
             LIMIT 50`,
            [req.user.userId]
        );

        res.json({
            sessions: sessions.map(session => ({
                id: session.id,
                start_time: session.start_time,
                end_time: session.end_time,
                status: session.status,
                cost: parseFloat(session.cost),
                duration: session.end_time
                    ? Math.ceil((new Date(session.end_time) - new Date(session.start_time)) / 60000)
                    : null,
                web_url: session.status === 'active'
                    ? `https://${process.env.DOMAIN}/terminal/${session.id}`
                    : null
            }))
        });
    } catch (error) {
        logger.error('获取会话列表失败:', error);
        res.status(500).json({ error: '服务器内部错误' });
    }
});

// 获取会话详情
router.get('/:sessionId', authenticateToken, async (req, res) => {
    try {
        const { sessionId } = req.params;

        const sessions = await executeQuery(
            `SELECT * FROM sessions
             WHERE id = ? AND user_id = ?`,
            [sessionId, req.user.userId]
        );

        if (sessions.length === 0) {
            return res.status(404).json({ error: '会话不存在' });
        }

        const session = sessions[0];
        const duration = session.end_time
            ? Math.ceil((new Date(session.end_time) - new Date(session.start_time)) / 60000)
            : Math.ceil((new Date() - new Date(session.start_time)) / 60000);

        res.json({
            session: {
                id: session.id,
                start_time: session.start_time,
                end_time: session.end_time,
                status: session.status,
                cost: parseFloat(session.cost),
                duration: duration,
                web_url: session.status === 'active'
                    ? `https://${process.env.DOMAIN}/terminal/${session.id}`
                    : null
            }
        });
    } catch (error) {
        logger.error('获取会话详情失败:', error);
        res.status(500).json({ error: '服务器内部错误' });
    }
});

// 结束会话
router.post('/:sessionId/terminate', authenticateToken, async (req, res) => {
    try {
        const { sessionId } = req.params;

        // 获取会话信息
        const sessions = await executeQuery(
            'SELECT * FROM sessions WHERE id = ? AND user_id = ? AND status = "active"',
            [sessionId, req.user.userId]
        );

        if (sessions.length === 0) {
            return res.status(404).json({ error: '活跃会话不存在' });
        }

        const session = sessions[0];

        // 停止并删除容器
        try {
            const container = docker.getContainer(session.container_id);
            await container.stop({ t: 10 });
            await container.remove();
        } catch (containerError) {
            logger.error('停止容器失败:', containerError);
        }

        // 计算费用
        const duration = Math.ceil((new Date() - new Date(session.start_time)) / 60000);
        const cost = duration * (parseFloat(process.env.PRICING_PER_MINUTE) || 0.15);

        // 更新会话状态和扣费
        await executeTransaction([
            {
                sql: `UPDATE sessions
                      SET end_time = CURRENT_TIMESTAMP, status = 'ended', cost = ?
                      WHERE id = ?`,
                params: [cost, sessionId]
            },
            {
                sql: 'UPDATE users SET balance = balance - ? WHERE id = ?',
                params: [cost, req.user.userId]
            },
            {
                sql: `INSERT INTO billing_records (user_id, session_id, amount, description)
                      VALUES (?, ?, ?, ?)`,
                params: [
                    req.user.userId,
                    sessionId,
                    -cost,
                    `会话使用费用 - ${duration}分钟`
                ]
            }
        ]);

        // 清除缓存
        await deleteCache(`session:${sessionId}`);

        logger.info('会话结束成功', {
            sessionId,
            userId: req.user.userId,
            duration,
            cost
        });

        res.json({
            message: '会话已结束',
            session: {
                id: sessionId,
                duration: duration,
                cost: cost,
                status: 'ended'
            }
        });

    } catch (error) {
        logger.error('结束会话失败:', error);
        res.status(500).json({ error: '服务器内部错误' });
    }
});

// 延长会话时间
router.post('/:sessionId/extend', [
    authenticateToken,
    checkBalance(parseFloat(process.env.PRICING_PER_MINUTE) * 30 || 4.5), // 至少30分钟余额
    body('minutes').isInt({ min: 1, max: 240 })
], async (req, res) => {
    try {
        const { sessionId } = req.params;
        const { minutes } = req.body;

        const sessions = await executeQuery(
            'SELECT * FROM sessions WHERE id = ? AND user_id = ? AND status = "active"',
            [sessionId, req.user.userId]
        );

        if (sessions.length === 0) {
            return res.status(404).json({ error: '活跃会话不存在' });
        }

        const additionalCost = minutes * (parseFloat(process.env.PRICING_PER_MINUTE) || 0.15);

        if (req.user.balance < additionalCost) {
            return res.status(402).json({
                error: '余额不足',
                required: additionalCost,
                current: req.user.balance
            });
        }

        logger.info('会话时间延长成功', {
            sessionId,
            userId: req.user.userId,
            minutes,
            additionalCost
        });

        res.json({
            message: '会话时间延长成功',
            extended_minutes: minutes,
            additional_cost: additionalCost
        });

    } catch (error) {
        logger.error('延长会话失败:', error);
        res.status(500).json({ error: '服务器内部错误' });
    }
});

module.exports = router;