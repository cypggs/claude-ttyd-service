const express = require('express');
const { body, validationResult } = require('express-validator');
const { executeQuery, executeTransaction } = require('../config/database');
const { authenticateToken, requireAdmin } = require('../middleware/auth');
const { logger } = require('../utils/logger');
const { cleanupExpiredSessions, cleanupOrphanContainers, systemHealthCheck } = require('../services/cleanup');

const router = express.Router();

// 所有admin路由都需要管理员权限
router.use(authenticateToken);
router.use(requireAdmin);

// 获取系统统计信息
router.get('/stats', async (req, res) => {
    try {
        // 用户统计
        const userStats = await executeQuery(`
            SELECT
                COUNT(*) as total_users,
                COUNT(CASE WHEN status = 'active' THEN 1 END) as active_users,
                COUNT(CASE WHEN created_at >= DATE_SUB(NOW(), INTERVAL 1 DAY) THEN 1 END) as new_users_today,
                COUNT(CASE WHEN created_at >= DATE_SUB(NOW(), INTERVAL 7 DAY) THEN 1 END) as new_users_week
            FROM users
        `);

        // 会话统计
        const sessionStats = await executeQuery(`
            SELECT
                COUNT(*) as total_sessions,
                COUNT(CASE WHEN status = 'active' THEN 1 END) as active_sessions,
                COUNT(CASE WHEN start_time >= DATE_SUB(NOW(), INTERVAL 1 DAY) THEN 1 END) as sessions_today,
                COALESCE(AVG(TIMESTAMPDIFF(MINUTE, start_time, end_time)), 0) as avg_duration
            FROM sessions
        `);

        // 收入统计
        const revenueStats = await executeQuery(`
            SELECT
                COALESCE(SUM(CASE WHEN amount < 0 THEN ABS(amount) ELSE 0 END), 0) as total_revenue,
                COALESCE(SUM(CASE WHEN amount < 0 AND created_at >= DATE_SUB(NOW(), INTERVAL 1 DAY) THEN ABS(amount) ELSE 0 END), 0) as revenue_today,
                COALESCE(SUM(CASE WHEN amount < 0 AND created_at >= DATE_SUB(NOW(), INTERVAL 7 DAY) THEN ABS(amount) ELSE 0 END), 0) as revenue_week,
                COALESCE(SUM(CASE WHEN amount < 0 AND created_at >= DATE_SUB(NOW(), INTERVAL 30 DAY) THEN ABS(amount) ELSE 0 END), 0) as revenue_month
            FROM billing_records
        `);

        // 系统资源统计
        const containerStats = await executeQuery(`
            SELECT
                COUNT(DISTINCT container_id) as unique_containers,
                AVG(cost) as avg_session_cost
            FROM sessions
            WHERE container_id IS NOT NULL
        `);

        res.json({
            users: {
                total: userStats[0].total_users,
                active: userStats[0].active_users,
                new_today: userStats[0].new_users_today,
                new_week: userStats[0].new_users_week
            },
            sessions: {
                total: sessionStats[0].total_sessions,
                active: sessionStats[0].active_sessions,
                today: sessionStats[0].sessions_today,
                avg_duration: Math.round(sessionStats[0].avg_duration)
            },
            revenue: {
                total: parseFloat(revenueStats[0].total_revenue),
                today: parseFloat(revenueStats[0].revenue_today),
                week: parseFloat(revenueStats[0].revenue_week),
                month: parseFloat(revenueStats[0].revenue_month)
            },
            system: {
                unique_containers: containerStats[0].unique_containers,
                avg_session_cost: parseFloat(containerStats[0].avg_session_cost || 0)
            }
        });

    } catch (error) {
        logger.error('获取系统统计失败:', error);
        res.status(500).json({ error: '服务器内部错误' });
    }
});

// 获取用户列表
router.get('/users', async (req, res) => {
    try {
        const { page = 1, limit = 20, status = 'all', search = '' } = req.query;
        const offset = (page - 1) * limit;

        let whereClause = 'WHERE 1=1';
        let queryParams = [];

        if (status !== 'all') {
            whereClause += ' AND status = ?';
            queryParams.push(status);
        }

        if (search) {
            whereClause += ' AND (username LIKE ? OR email LIKE ?)';
            queryParams.push(`%${search}%`, `%${search}%`);
        }

        const users = await executeQuery(`
            SELECT
                u.id, u.username, u.email, u.balance, u.status,
                u.created_at, u.last_login_at, u.login_count,
                COUNT(s.id) as total_sessions,
                COALESCE(SUM(s.cost), 0) as total_spent
            FROM users u
            LEFT JOIN sessions s ON u.id = s.user_id
            ${whereClause}
            GROUP BY u.id
            ORDER BY u.created_at DESC
            LIMIT ? OFFSET ?
        `, [...queryParams, parseInt(limit), parseInt(offset)]);

        const totalCount = await executeQuery(`
            SELECT COUNT(*) as count FROM users ${whereClause}
        `, queryParams);

        res.json({
            users: users.map(user => ({
                id: user.id,
                username: user.username,
                email: user.email,
                balance: parseFloat(user.balance),
                status: user.status,
                created_at: user.created_at,
                last_login_at: user.last_login_at,
                login_count: user.login_count,
                total_sessions: user.total_sessions,
                total_spent: parseFloat(user.total_spent)
            })),
            pagination: {
                current_page: parseInt(page),
                total_pages: Math.ceil(totalCount[0].count / limit),
                total_records: totalCount[0].count
            }
        });

    } catch (error) {
        logger.error('获取用户列表失败:', error);
        res.status(500).json({ error: '服务器内部错误' });
    }
});

// 获取用户详情
router.get('/users/:userId', async (req, res) => {
    try {
        const { userId } = req.params;

        const users = await executeQuery(`
            SELECT * FROM users WHERE id = ?
        `, [userId]);

        if (users.length === 0) {
            return res.status(404).json({ error: '用户不存在' });
        }

        const user = users[0];

        // 获取用户会话统计
        const sessionStats = await executeQuery(`
            SELECT
                COUNT(*) as total_sessions,
                COUNT(CASE WHEN status = 'active' THEN 1 END) as active_sessions,
                COALESCE(SUM(cost), 0) as total_spent,
                COALESCE(AVG(TIMESTAMPDIFF(MINUTE, start_time, end_time)), 0) as avg_duration
            FROM sessions WHERE user_id = ?
        `, [userId]);

        // 获取最近的会话
        const recentSessions = await executeQuery(`
            SELECT id, start_time, end_time, status, cost
            FROM sessions
            WHERE user_id = ?
            ORDER BY start_time DESC
            LIMIT 10
        `, [userId]);

        // 获取最近的账单记录
        const recentBilling = await executeQuery(`
            SELECT id, amount, description, created_at
            FROM billing_records
            WHERE user_id = ?
            ORDER BY created_at DESC
            LIMIT 10
        `, [userId]);

        res.json({
            user: {
                id: user.id,
                username: user.username,
                email: user.email,
                balance: parseFloat(user.balance),
                status: user.status,
                created_at: user.created_at,
                updated_at: user.updated_at,
                last_login_at: user.last_login_at,
                login_count: user.login_count,
                claude_api_key: !!user.claude_api_key
            },
            stats: {
                total_sessions: sessionStats[0].total_sessions,
                active_sessions: sessionStats[0].active_sessions,
                total_spent: parseFloat(sessionStats[0].total_spent),
                avg_duration: Math.round(sessionStats[0].avg_duration)
            },
            recent_sessions: recentSessions.map(session => ({
                id: session.id,
                start_time: session.start_time,
                end_time: session.end_time,
                status: session.status,
                cost: parseFloat(session.cost)
            })),
            recent_billing: recentBilling.map(record => ({
                id: record.id,
                amount: parseFloat(record.amount),
                description: record.description,
                created_at: record.created_at
            }))
        });

    } catch (error) {
        logger.error('获取用户详情失败:', error);
        res.status(500).json({ error: '服务器内部错误' });
    }
});

// 更新用户状态
router.put('/users/:userId/status', [
    body('status').isIn(['active', 'suspended', 'deleted']),
    body('reason').optional().isLength({ max: 255 })
], async (req, res) => {
    try {
        const errors = validationResult(req);
        if (!errors.isEmpty()) {
            return res.status(400).json({ error: '状态值不合法' });
        }

        const { userId } = req.params;
        const { status, reason } = req.body;

        // 检查用户是否存在
        const users = await executeQuery('SELECT id, status FROM users WHERE id = ?', [userId]);
        if (users.length === 0) {
            return res.status(404).json({ error: '用户不存在' });
        }

        const oldStatus = users[0].status;

        // 更新用户状态
        await executeQuery(
            'UPDATE users SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
            [status, userId]
        );

        // 如果用户被暂停或删除，结束所有活跃会话
        if (status === 'suspended' || status === 'deleted') {
            const activeSessions = await executeQuery(
                'SELECT id FROM sessions WHERE user_id = ? AND status = "active"',
                [userId]
            );

            for (const session of activeSessions) {
                // 这里应该调用终止会话的逻辑
                await executeQuery(
                    'UPDATE sessions SET status = "ended", end_time = CURRENT_TIMESTAMP WHERE id = ?',
                    [session.id]
                );
            }
        }

        logger.audit('USER_STATUS_CHANGE', req.user.userId, {
            targetUserId: userId,
            oldStatus,
            newStatus: status,
            reason,
            ip: req.ip
        });

        res.json({
            message: '用户状态更新成功',
            user_id: userId,
            old_status: oldStatus,
            new_status: status
        });

    } catch (error) {
        logger.error('更新用户状态失败:', error);
        res.status(500).json({ error: '服务器内部错误' });
    }
});

// 调整用户余额
router.post('/users/:userId/balance', [
    body('amount').isFloat(),
    body('type').isIn(['add', 'subtract', 'set']),
    body('reason').notEmpty().isLength({ max: 255 })
], async (req, res) => {
    try {
        const errors = validationResult(req);
        if (!errors.isEmpty()) {
            return res.status(400).json({ error: '参数不合法' });
        }

        const { userId } = req.params;
        const { amount, type, reason } = req.body;

        // 检查用户是否存在
        const users = await executeQuery('SELECT id, balance FROM users WHERE id = ?', [userId]);
        if (users.length === 0) {
            return res.status(404).json({ error: '用户不存在' });
        }

        const oldBalance = parseFloat(users[0].balance);
        let newBalance;

        switch (type) {
            case 'add':
                newBalance = oldBalance + amount;
                break;
            case 'subtract':
                newBalance = Math.max(0, oldBalance - amount);
                break;
            case 'set':
                newBalance = Math.max(0, amount);
                break;
        }

        const balanceChange = newBalance - oldBalance;

        // 更新余额和记录
        await executeTransaction([
            {
                sql: 'UPDATE users SET balance = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
                params: [newBalance, userId]
            },
            {
                sql: `INSERT INTO billing_records (user_id, amount, description, transaction_type)
                      VALUES (?, ?, ?, ?)`,
                params: [
                    userId,
                    balanceChange,
                    `管理员操作: ${reason}`,
                    balanceChange > 0 ? 'bonus' : 'charge'
                ]
            }
        ]);

        logger.audit('BALANCE_ADJUSTMENT', req.user.userId, {
            targetUserId: userId,
            oldBalance,
            newBalance,
            amount: balanceChange,
            type,
            reason,
            ip: req.ip
        });

        res.json({
            message: '余额调整成功',
            user_id: userId,
            old_balance: oldBalance,
            new_balance: newBalance,
            change_amount: balanceChange
        });

    } catch (error) {
        logger.error('调整用户余额失败:', error);
        res.status(500).json({ error: '服务器内部错误' });
    }
});

// 获取所有会话列表
router.get('/sessions', async (req, res) => {
    try {
        const { page = 1, limit = 20, status = 'all', user_id } = req.query;
        const offset = (page - 1) * limit;

        let whereClause = 'WHERE 1=1';
        let queryParams = [];

        if (status !== 'all') {
            whereClause += ' AND s.status = ?';
            queryParams.push(status);
        }

        if (user_id) {
            whereClause += ' AND s.user_id = ?';
            queryParams.push(user_id);
        }

        const sessions = await executeQuery(`
            SELECT
                s.id, s.user_id, s.container_id, s.ttyd_port,
                s.start_time, s.end_time, s.status, s.cost,
                u.username, u.email
            FROM sessions s
            JOIN users u ON s.user_id = u.id
            ${whereClause}
            ORDER BY s.start_time DESC
            LIMIT ? OFFSET ?
        `, [...queryParams, parseInt(limit), parseInt(offset)]);

        const totalCount = await executeQuery(`
            SELECT COUNT(*) as count
            FROM sessions s
            JOIN users u ON s.user_id = u.id
            ${whereClause}
        `, queryParams);

        res.json({
            sessions: sessions.map(session => ({
                id: session.id,
                user: {
                    id: session.user_id,
                    username: session.username,
                    email: session.email
                },
                container_id: session.container_id,
                ttyd_port: session.ttyd_port,
                start_time: session.start_time,
                end_time: session.end_time,
                status: session.status,
                cost: parseFloat(session.cost),
                duration: session.end_time
                    ? Math.ceil((new Date(session.end_time) - new Date(session.start_time)) / 60000)
                    : null
            })),
            pagination: {
                current_page: parseInt(page),
                total_pages: Math.ceil(totalCount[0].count / limit),
                total_records: totalCount[0].count
            }
        });

    } catch (error) {
        logger.error('获取会话列表失败:', error);
        res.status(500).json({ error: '服务器内部错误' });
    }
});

// 强制结束会话
router.post('/sessions/:sessionId/terminate', async (req, res) => {
    try {
        const { sessionId } = req.params;
        const { reason } = req.body;

        // 获取会话信息
        const sessions = await executeQuery(`
            SELECT s.*, u.username
            FROM sessions s
            JOIN users u ON s.user_id = u.id
            WHERE s.id = ? AND s.status = 'active'
        `, [sessionId]);

        if (sessions.length === 0) {
            return res.status(404).json({ error: '活跃会话不存在' });
        }

        const session = sessions[0];

        // 计算费用
        const duration = Math.ceil((new Date() - new Date(session.start_time)) / 60000);
        const cost = duration * (parseFloat(process.env.PRICING_PER_MINUTE) || 0.15);

        // 结束会话和扣费
        await executeTransaction([
            {
                sql: `UPDATE sessions
                      SET end_time = CURRENT_TIMESTAMP, status = 'ended', cost = ?
                      WHERE id = ?`,
                params: [cost, sessionId]
            },
            {
                sql: 'UPDATE users SET balance = balance - ? WHERE id = ?',
                params: [cost, session.user_id]
            },
            {
                sql: `INSERT INTO billing_records (user_id, session_id, amount, description)
                      VALUES (?, ?, ?, ?)`,
                params: [
                    session.user_id,
                    sessionId,
                    -cost,
                    `管理员强制结束会话: ${reason || '未提供原因'}`
                ]
            }
        ]);

        logger.audit('ADMIN_SESSION_TERMINATE', req.user.userId, {
            sessionId,
            targetUserId: session.user_id,
            targetUsername: session.username,
            duration,
            cost,
            reason,
            ip: req.ip
        });

        res.json({
            message: '会话强制结束成功',
            session_id: sessionId,
            username: session.username,
            duration: duration,
            cost: cost
        });

    } catch (error) {
        logger.error('强制结束会话失败:', error);
        res.status(500).json({ error: '服务器内部错误' });
    }
});

// 系统维护操作
router.post('/maintenance/cleanup', async (req, res) => {
    try {
        const { type } = req.body;

        let result;
        switch (type) {
            case 'sessions':
                result = await cleanupExpiredSessions();
                break;
            case 'containers':
                result = await cleanupOrphanContainers();
                break;
            case 'all':
                const sessions = await cleanupExpiredSessions();
                const containers = await cleanupOrphanContainers();
                result = { sessions, containers };
                break;
            default:
                return res.status(400).json({ error: '清理类型不合法' });
        }

        logger.audit('MAINTENANCE_CLEANUP', req.user.userId, {
            type,
            result,
            ip: req.ip
        });

        res.json({
            message: '清理操作完成',
            type: type,
            result: result
        });

    } catch (error) {
        logger.error('系统清理失败:', error);
        res.status(500).json({ error: '系统清理失败' });
    }
});

// 系统健康检查
router.get('/health', async (req, res) => {
    try {
        const healthStatus = await systemHealthCheck();
        res.json(healthStatus);
    } catch (error) {
        logger.error('健康检查失败:', error);
        res.status(500).json({ error: '健康检查失败' });
    }
});

// 获取系统配置
router.get('/config', async (req, res) => {
    try {
        const config = await executeQuery(`
            SELECT config_key, config_value, description, is_public
            FROM system_config
            ORDER BY config_key
        `);

        res.json({
            config: config.map(item => ({
                key: item.config_key,
                value: item.config_value,
                description: item.description,
                is_public: item.is_public
            }))
        });

    } catch (error) {
        logger.error('获取系统配置失败:', error);
        res.status(500).json({ error: '服务器内部错误' });
    }
});

// 更新系统配置
router.put('/config/:key', [
    body('value').notEmpty(),
    body('description').optional().isLength({ max: 255 })
], async (req, res) => {
    try {
        const errors = validationResult(req);
        if (!errors.isEmpty()) {
            return res.status(400).json({ error: '配置值不能为空' });
        }

        const { key } = req.params;
        const { value, description } = req.body;

        // 检查配置是否存在
        const existing = await executeQuery(
            'SELECT id FROM system_config WHERE config_key = ?',
            [key]
        );

        if (existing.length === 0) {
            return res.status(404).json({ error: '配置项不存在' });
        }

        // 更新配置
        const updateFields = ['config_value = ?'];
        const updateValues = [value];

        if (description !== undefined) {
            updateFields.push('description = ?');
            updateValues.push(description);
        }

        updateValues.push(key);

        await executeQuery(
            `UPDATE system_config
             SET ${updateFields.join(', ')}, updated_at = CURRENT_TIMESTAMP
             WHERE config_key = ?`,
            updateValues
        );

        logger.audit('CONFIG_UPDATE', req.user.userId, {
            configKey: key,
            newValue: value,
            description,
            ip: req.ip
        });

        res.json({
            message: '配置更新成功',
            key: key,
            value: value
        });

    } catch (error) {
        logger.error('更新系统配置失败:', error);
        res.status(500).json({ error: '服务器内部错误' });
    }
});

// 获取审计日志
router.get('/audit-logs', async (req, res) => {
    try {
        const { page = 1, limit = 50, action, user_id } = req.query;
        const offset = (page - 1) * limit;

        let whereClause = 'WHERE 1=1';
        let queryParams = [];

        if (action) {
            whereClause += ' AND action = ?';
            queryParams.push(action);
        }

        if (user_id) {
            whereClause += ' AND user_id = ?';
            queryParams.push(user_id);
        }

        const logs = await executeQuery(`
            SELECT
                al.id, al.user_id, al.action, al.resource_type,
                al.resource_id, al.details, al.ip_address,
                al.created_at, u.username
            FROM audit_logs al
            LEFT JOIN users u ON al.user_id = u.id
            ${whereClause}
            ORDER BY al.created_at DESC
            LIMIT ? OFFSET ?
        `, [...queryParams, parseInt(limit), parseInt(offset)]);

        const totalCount = await executeQuery(`
            SELECT COUNT(*) as count FROM audit_logs ${whereClause}
        `, queryParams);

        res.json({
            logs: logs.map(log => ({
                id: log.id,
                user: {
                    id: log.user_id,
                    username: log.username
                },
                action: log.action,
                resource_type: log.resource_type,
                resource_id: log.resource_id,
                details: log.details ? JSON.parse(log.details) : null,
                ip_address: log.ip_address,
                created_at: log.created_at
            })),
            pagination: {
                current_page: parseInt(page),
                total_pages: Math.ceil(totalCount[0].count / limit),
                total_records: totalCount[0].count
            }
        });

    } catch (error) {
        logger.error('获取审计日志失败:', error);
        res.status(500).json({ error: '服务器内部错误' });
    }
});

module.exports = router;