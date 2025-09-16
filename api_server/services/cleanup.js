const cron = require('node-cron');
const Docker = require('dockerode');
const { executeQuery, executeTransaction } = require('../config/database');
const { deleteCache } = require('../config/redis');
const { logger } = require('../utils/logger');

const docker = new Docker();

// 清理过期会话
async function cleanupExpiredSessions() {
    logger.info('开始清理过期会话...');

    try {
        const timeout = parseInt(process.env.SESSION_TIMEOUT) || 3600; // 默认1小时

        // 查找超时的活跃会话
        const expiredSessions = await executeQuery(`
            SELECT id, container_id, user_id, start_time
            FROM sessions
            WHERE status = 'active'
            AND TIMESTAMPDIFF(SECOND, start_time, NOW()) > ?
        `, [timeout]);

        logger.info(`发现 ${expiredSessions.length} 个过期会话`);

        for (const session of expiredSessions) {
            try {
                // 停止并删除容器
                if (session.container_id) {
                    try {
                        const container = docker.getContainer(session.container_id);
                        await container.stop({ t: 10 });
                        await container.remove();
                        logger.info(`容器 ${session.container_id} 已清理`);
                    } catch (containerError) {
                        logger.warn(`清理容器失败: ${containerError.message}`, {
                            containerId: session.container_id,
                            sessionId: session.id
                        });
                    }
                }

                // 计算费用
                const duration = Math.ceil((new Date() - new Date(session.start_time)) / 60000);
                const cost = duration * (parseFloat(process.env.PRICING_PER_MINUTE) || 0.15);

                // 更新会话状态和扣费
                await executeTransaction([
                    {
                        sql: `UPDATE sessions
                              SET end_time = CURRENT_TIMESTAMP, status = 'expired', cost = ?
                              WHERE id = ?`,
                        params: [cost, session.id]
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
                            session.id,
                            -cost,
                            `会话超时自动结算 - ${duration}分钟`
                        ]
                    }
                ]);

                // 清除缓存
                await deleteCache(`session:${session.id}`);

                logger.info(`会话 ${session.id} 已自动结算`, {
                    userId: session.user_id,
                    duration,
                    cost
                });

                // 记录审计日志
                logger.audit('SESSION_EXPIRED', session.user_id, {
                    sessionId: session.id,
                    duration,
                    cost,
                    reason: 'timeout'
                });

            } catch (error) {
                logger.error(`清理会话 ${session.id} 失败:`, error);
            }
        }

        logger.info(`会话清理完成，处理了 ${expiredSessions.length} 个过期会话`);
        return expiredSessions.length;

    } catch (error) {
        logger.error('清理过期会话失败:', error);
        throw error;
    }
}

// 清理孤儿容器
async function cleanupOrphanContainers() {
    logger.info('开始清理孤儿容器...');

    try {
        // 获取所有claude_ttyd容器
        const containers = await docker.listContainers({
            all: true,
            filters: {
                name: ['claude_ttyd_']
            }
        });

        let cleanedCount = 0;

        for (const containerInfo of containers) {
            const containerId = containerInfo.Id;
            const containerName = containerInfo.Names[0]?.replace('/', '');

            try {
                // 从容器名提取会话ID
                const sessionIdMatch = containerName.match(/claude_ttyd_(.+)/);
                if (!sessionIdMatch) continue;

                const sessionId = sessionIdMatch[1];

                // 检查数据库中是否存在对应的会话
                const sessions = await executeQuery(
                    'SELECT id, status FROM sessions WHERE id = ?',
                    [sessionId]
                );

                let shouldCleanup = false;

                if (sessions.length === 0) {
                    // 数据库中没有对应会话记录
                    shouldCleanup = true;
                    logger.warn(`发现孤儿容器: ${containerName} (无对应会话记录)`);
                } else if (sessions[0].status !== 'active') {
                    // 会话已结束但容器仍在运行
                    shouldCleanup = true;
                    logger.warn(`发现过期容器: ${containerName} (会话状态: ${sessions[0].status})`);
                }

                if (shouldCleanup) {
                    const container = docker.getContainer(containerId);

                    // 如果容器正在运行，先停止
                    if (containerInfo.State === 'running') {
                        await container.stop({ t: 10 });
                    }

                    // 删除容器
                    await container.remove();
                    cleanedCount++;

                    logger.info(`清理容器成功: ${containerName}`);

                    // 记录审计日志
                    logger.audit('CONTAINER_CLEANUP', null, {
                        containerId,
                        containerName,
                        sessionId,
                        reason: sessions.length === 0 ? 'orphan' : 'expired'
                    });
                }

            } catch (error) {
                logger.error(`清理容器 ${containerId} 失败:`, error);
            }
        }

        logger.info(`容器清理完成，清理了 ${cleanedCount} 个容器`);
        return cleanedCount;

    } catch (error) {
        logger.error('清理孤儿容器失败:', error);
        throw error;
    }
}

// 清理旧日志和缓存
async function cleanupOldData() {
    logger.info('开始清理旧数据...');

    try {
        const cleanupTasks = [];

        // 清理超过90天的已结束会话记录
        cleanupTasks.push(
            executeQuery(`
                DELETE FROM sessions
                WHERE status IN ('ended', 'expired')
                AND end_time < DATE_SUB(NOW(), INTERVAL 90 DAY)
            `).then(result => {
                logger.info(`清理了 ${result.affectedRows} 条旧会话记录`);
                return result.affectedRows;
            })
        );

        // 清理超过180天的账单记录
        cleanupTasks.push(
            executeQuery(`
                DELETE FROM billing_records
                WHERE created_at < DATE_SUB(NOW(), INTERVAL 180 DAY)
            `).then(result => {
                logger.info(`清理了 ${result.affectedRows} 条旧账单记录`);
                return result.affectedRows;
            })
        );

        // 执行所有清理任务
        const results = await Promise.all(cleanupTasks);
        const totalCleaned = results.reduce((sum, count) => sum + count, 0);

        logger.info(`数据清理完成，共清理 ${totalCleaned} 条记录`);
        return totalCleaned;

    } catch (error) {
        logger.error('清理旧数据失败:', error);
        throw error;
    }
}

// 系统健康检查
async function systemHealthCheck() {
    logger.info('执行系统健康检查...');

    const healthStatus = {
        timestamp: new Date().toISOString(),
        services: {},
        alerts: []
    };

    try {
        // 检查数据库连接
        try {
            await executeQuery('SELECT 1');
            healthStatus.services.database = 'healthy';
        } catch (error) {
            healthStatus.services.database = 'unhealthy';
            healthStatus.alerts.push('数据库连接异常');
        }

        // 检查Docker守护进程
        try {
            await docker.ping();
            healthStatus.services.docker = 'healthy';
        } catch (error) {
            healthStatus.services.docker = 'unhealthy';
            healthStatus.alerts.push('Docker服务异常');
        }

        // 检查活跃会话数量
        try {
            const activeSessions = await executeQuery(
                'SELECT COUNT(*) as count FROM sessions WHERE status = "active"'
            );
            const activeCount = activeSessions[0].count;
            const maxSessions = parseInt(process.env.MAX_CONCURRENT_SESSIONS) || 50;

            healthStatus.services.sessions = {
                active: activeCount,
                max: maxSessions,
                utilization: Math.round((activeCount / maxSessions) * 100)
            };

            if (activeCount > maxSessions * 0.9) {
                healthStatus.alerts.push('会话数量接近上限');
            }
        } catch (error) {
            healthStatus.services.sessions = 'error';
            healthStatus.alerts.push('会话状态检查失败');
        }

        // 检查系统资源
        const memUsage = process.memoryUsage();
        healthStatus.system = {
            memory: {
                used: Math.round(memUsage.heapUsed / 1024 / 1024),
                total: Math.round(memUsage.heapTotal / 1024 / 1024)
            },
            uptime: Math.round(process.uptime())
        };

        // 记录健康检查结果
        if (healthStatus.alerts.length > 0) {
            logger.warn('系统健康检查发现问题', healthStatus);
        } else {
            logger.info('系统健康检查正常', healthStatus);
        }

        // 记录性能指标
        logger.performance('system_health_check', 'completed', healthStatus);

        return healthStatus;

    } catch (error) {
        logger.error('系统健康检查失败:', error);
        throw error;
    }
}

// 设置定时任务
function setupCleanupJobs() {
    // 每5分钟清理过期会话
    cron.schedule('*/5 * * * *', async () => {
        try {
            await cleanupExpiredSessions();
        } catch (error) {
            logger.error('定时清理过期会话失败:', error);
        }
    });

    // 每30分钟清理孤儿容器
    cron.schedule('*/30 * * * *', async () => {
        try {
            await cleanupOrphanContainers();
        } catch (error) {
            logger.error('定时清理孤儿容器失败:', error);
        }
    });

    // 每天凌晨2点清理旧数据
    cron.schedule('0 2 * * *', async () => {
        try {
            await cleanupOldData();
        } catch (error) {
            logger.error('定时清理旧数据失败:', error);
        }
    });

    // 每小时执行健康检查
    cron.schedule('0 * * * *', async () => {
        try {
            await systemHealthCheck();
        } catch (error) {
            logger.error('定时健康检查失败:', error);
        }
    });

    logger.info('清理任务和健康检查已启动');
}

module.exports = {
    cleanupExpiredSessions,
    cleanupOrphanContainers,
    cleanupOldData,
    systemHealthCheck,
    setupCleanupJobs
};