const express = require('express');
const bcrypt = require('bcryptjs');
const { body, validationResult } = require('express-validator');
const { executeQuery } = require('../config/database');
const { setCache, deleteCache } = require('../config/redis');
const { authenticateToken } = require('../middleware/auth');
const { logger } = require('../utils/logger');

const router = express.Router();

// 获取用户个人资料
router.get('/profile', authenticateToken, async (req, res) => {
    try {
        const users = await executeQuery(
            `SELECT id, username, email, balance, created_at, last_login_at, login_count
             FROM users WHERE id = ?`,
            [req.user.userId]
        );

        if (users.length === 0) {
            return res.status(404).json({ error: '用户不存在' });
        }

        const user = users[0];

        // 获取用户统计信息
        const stats = await executeQuery(`
            SELECT
                COUNT(*) as total_sessions,
                COALESCE(SUM(cost), 0) as total_spent,
                COALESCE(AVG(TIMESTAMPDIFF(MINUTE, start_time, end_time)), 0) as avg_duration
            FROM sessions
            WHERE user_id = ? AND status IN ('ended', 'expired')
        `, [req.user.userId]);

        res.json({
            user: {
                id: user.id,
                username: user.username,
                email: user.email,
                balance: parseFloat(user.balance),
                created_at: user.created_at,
                last_login_at: user.last_login_at,
                login_count: user.login_count,
                stats: {
                    total_sessions: stats[0].total_sessions,
                    total_spent: parseFloat(stats[0].total_spent),
                    avg_duration: Math.round(stats[0].avg_duration)
                }
            }
        });

    } catch (error) {
        logger.error('获取用户资料失败:', error);
        res.status(500).json({ error: '服务器内部错误' });
    }
});

// 更新用户个人资料
router.put('/profile', [
    authenticateToken,
    body('claude_api_key').optional().isLength({ min: 20 }),
    body('anthropic_base_url').optional().isURL(),
    body('email').optional().isEmail().normalizeEmail()
], async (req, res) => {
    try {
        const errors = validationResult(req);
        if (!errors.isEmpty()) {
            return res.status(400).json({
                error: '输入数据不合法',
                details: errors.array()
            });
        }

        const { claude_api_key, anthropic_base_url, email } = req.body;
        const updateFields = [];
        const updateValues = [];

        if (claude_api_key !== undefined) {
            updateFields.push('claude_api_key = ?');
            updateValues.push(claude_api_key || null);
        }

        if (anthropic_base_url !== undefined) {
            updateFields.push('anthropic_base_url = ?');
            updateValues.push(anthropic_base_url || null);
        }

        if (email !== undefined) {
            // 检查邮箱是否已被使用
            const existingUsers = await executeQuery(
                'SELECT id FROM users WHERE email = ? AND id != ?',
                [email, req.user.userId]
            );

            if (existingUsers.length > 0) {
                return res.status(409).json({ error: '邮箱已被使用' });
            }

            updateFields.push('email = ?');
            updateValues.push(email);
        }

        if (updateFields.length === 0) {
            return res.status(400).json({ error: '没有提供要更新的字段' });
        }

        updateValues.push(req.user.userId);

        await executeQuery(
            `UPDATE users SET ${updateFields.join(', ')}, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
            updateValues
        );

        // 清除用户缓存
        await deleteCache(`user:${req.user.userId}`);

        logger.audit('PROFILE_UPDATE', req.user.userId, {
            updatedFields: updateFields,
            ip: req.ip
        });

        res.json({ message: '个人资料更新成功' });

    } catch (error) {
        logger.error('更新用户资料失败:', error);
        res.status(500).json({ error: '服务器内部错误' });
    }
});

// 修改密码
router.put('/password', [
    authenticateToken,
    body('current_password').notEmpty(),
    body('new_password').isLength({ min: 8 }).matches(/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)/)
], async (req, res) => {
    try {
        const errors = validationResult(req);
        if (!errors.isEmpty()) {
            return res.status(400).json({
                error: '新密码必须至少8位，包含大小写字母和数字',
                details: errors.array()
            });
        }

        const { current_password, new_password } = req.body;

        // 获取当前密码哈希
        const users = await executeQuery(
            'SELECT password_hash FROM users WHERE id = ?',
            [req.user.userId]
        );

        if (users.length === 0) {
            return res.status(404).json({ error: '用户不存在' });
        }

        // 验证当前密码
        const isValidPassword = await bcrypt.compare(current_password, users[0].password_hash);
        if (!isValidPassword) {
            logger.security('Invalid password change attempt', {
                userId: req.user.userId,
                ip: req.ip,
                userAgent: req.get('User-Agent')
            });
            return res.status(401).json({ error: '当前密码错误' });
        }

        // 检查新密码是否与当前密码相同
        const isSamePassword = await bcrypt.compare(new_password, users[0].password_hash);
        if (isSamePassword) {
            return res.status(400).json({ error: '新密码不能与当前密码相同' });
        }

        // 加密新密码
        const saltRounds = 12;
        const newPasswordHash = await bcrypt.hash(new_password, saltRounds);

        // 更新密码
        await executeQuery(
            'UPDATE users SET password_hash = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
            [newPasswordHash, req.user.userId]
        );

        // 清除用户缓存
        await deleteCache(`user:${req.user.userId}`);

        logger.audit('PASSWORD_CHANGE', req.user.userId, {
            ip: req.ip,
            userAgent: req.get('User-Agent')
        });

        res.json({ message: '密码修改成功' });

    } catch (error) {
        logger.error('修改密码失败:', error);
        res.status(500).json({ error: '服务器内部错误' });
    }
});

// 获取用户设置
router.get('/settings', authenticateToken, async (req, res) => {
    try {
        const settings = await executeQuery(
            `SELECT * FROM user_settings WHERE user_id = ?`,
            [req.user.userId]
        );

        if (settings.length === 0) {
            // 创建默认设置
            await executeQuery(
                `INSERT INTO user_settings (user_id) VALUES (?)`,
                [req.user.userId]
            );

            return res.json({
                settings: {
                    default_session_timeout: 3600,
                    auto_extend_session: false,
                    notification_email: true,
                    notification_balance_low: true,
                    low_balance_threshold: 5.00,
                    theme: 'auto',
                    language: 'zh-CN'
                }
            });
        }

        const userSettings = settings[0];
        res.json({
            settings: {
                default_session_timeout: userSettings.default_session_timeout,
                auto_extend_session: userSettings.auto_extend_session,
                notification_email: userSettings.notification_email,
                notification_balance_low: userSettings.notification_balance_low,
                low_balance_threshold: parseFloat(userSettings.low_balance_threshold),
                theme: userSettings.theme,
                language: userSettings.language
            }
        });

    } catch (error) {
        logger.error('获取用户设置失败:', error);
        res.status(500).json({ error: '服务器内部错误' });
    }
});

// 更新用户设置
router.put('/settings', [
    authenticateToken,
    body('default_session_timeout').optional().isInt({ min: 300, max: 14400 }),
    body('auto_extend_session').optional().isBoolean(),
    body('notification_email').optional().isBoolean(),
    body('notification_balance_low').optional().isBoolean(),
    body('low_balance_threshold').optional().isFloat({ min: 0, max: 100 }),
    body('theme').optional().isIn(['light', 'dark', 'auto']),
    body('language').optional().isIn(['zh-CN', 'en-US'])
], async (req, res) => {
    try {
        const errors = validationResult(req);
        if (!errors.isEmpty()) {
            return res.status(400).json({
                error: '设置参数不合法',
                details: errors.array()
            });
        }

        const {
            default_session_timeout,
            auto_extend_session,
            notification_email,
            notification_balance_low,
            low_balance_threshold,
            theme,
            language
        } = req.body;

        const updateFields = [];
        const updateValues = [];

        if (default_session_timeout !== undefined) {
            updateFields.push('default_session_timeout = ?');
            updateValues.push(default_session_timeout);
        }

        if (auto_extend_session !== undefined) {
            updateFields.push('auto_extend_session = ?');
            updateValues.push(auto_extend_session);
        }

        if (notification_email !== undefined) {
            updateFields.push('notification_email = ?');
            updateValues.push(notification_email);
        }

        if (notification_balance_low !== undefined) {
            updateFields.push('notification_balance_low = ?');
            updateValues.push(notification_balance_low);
        }

        if (low_balance_threshold !== undefined) {
            updateFields.push('low_balance_threshold = ?');
            updateValues.push(low_balance_threshold);
        }

        if (theme !== undefined) {
            updateFields.push('theme = ?');
            updateValues.push(theme);
        }

        if (language !== undefined) {
            updateFields.push('language = ?');
            updateValues.push(language);
        }

        if (updateFields.length === 0) {
            return res.status(400).json({ error: '没有提供要更新的设置' });
        }

        updateValues.push(req.user.userId);

        await executeQuery(
            `UPDATE user_settings
             SET ${updateFields.join(', ')}, updated_at = CURRENT_TIMESTAMP
             WHERE user_id = ?`,
            updateValues
        );

        logger.audit('SETTINGS_UPDATE', req.user.userId, {
            updatedFields: updateFields,
            ip: req.ip
        });

        res.json({ message: '设置更新成功' });

    } catch (error) {
        logger.error('更新用户设置失败:', error);
        res.status(500).json({ error: '服务器内部错误' });
    }
});

// 获取用户使用统计
router.get('/statistics', authenticateToken, async (req, res) => {
    try {
        const { period = 'month' } = req.query;

        let dateFilter = '';
        let groupBy = '';
        let dateFormat = '';

        switch (period) {
            case 'week':
                dateFilter = 'AND start_time >= DATE_SUB(NOW(), INTERVAL 1 WEEK)';
                groupBy = 'DATE(start_time)';
                dateFormat = '%Y-%m-%d';
                break;
            case 'month':
                dateFilter = 'AND start_time >= DATE_SUB(NOW(), INTERVAL 1 MONTH)';
                groupBy = 'DATE(start_time)';
                dateFormat = '%Y-%m-%d';
                break;
            case 'year':
                dateFilter = 'AND start_time >= DATE_SUB(NOW(), INTERVAL 1 YEAR)';
                groupBy = 'DATE_FORMAT(start_time, "%Y-%m")';
                dateFormat = '%Y-%m';
                break;
            default:
                dateFilter = 'AND start_time >= DATE_SUB(NOW(), INTERVAL 1 MONTH)';
                groupBy = 'DATE(start_time)';
                dateFormat = '%Y-%m-%d';
        }

        // 获取每日/每月统计
        const dailyStats = await executeQuery(`
            SELECT
                DATE_FORMAT(start_time, '${dateFormat}') as date,
                COUNT(*) as sessions_count,
                COALESCE(SUM(cost), 0) as total_cost,
                COALESCE(AVG(TIMESTAMPDIFF(MINUTE, start_time, end_time)), 0) as avg_duration
            FROM sessions
            WHERE user_id = ? AND status IN ('ended', 'expired') ${dateFilter}
            GROUP BY ${groupBy}
            ORDER BY date
        `, [req.user.userId]);

        // 获取总体统计
        const overallStats = await executeQuery(`
            SELECT
                COUNT(*) as total_sessions,
                COALESCE(SUM(cost), 0) as total_cost,
                COALESCE(SUM(TIMESTAMPDIFF(MINUTE, start_time, end_time)), 0) as total_minutes,
                COALESCE(AVG(TIMESTAMPDIFF(MINUTE, start_time, end_time)), 0) as avg_duration,
                MIN(start_time) as first_session,
                MAX(start_time) as last_session
            FROM sessions
            WHERE user_id = ? AND status IN ('ended', 'expired') ${dateFilter}
        `, [req.user.userId]);

        // 获取当前活跃会话
        const activeSessions = await executeQuery(`
            SELECT COUNT(*) as active_count
            FROM sessions
            WHERE user_id = ? AND status = 'active'
        `, [req.user.userId]);

        res.json({
            period: period,
            daily_stats: dailyStats.map(stat => ({
                date: stat.date,
                sessions_count: stat.sessions_count,
                total_cost: parseFloat(stat.total_cost),
                avg_duration: Math.round(stat.avg_duration)
            })),
            overall_stats: {
                total_sessions: overallStats[0].total_sessions,
                total_cost: parseFloat(overallStats[0].total_cost),
                total_minutes: overallStats[0].total_minutes,
                avg_duration: Math.round(overallStats[0].avg_duration),
                first_session: overallStats[0].first_session,
                last_session: overallStats[0].last_session,
                active_sessions: activeSessions[0].active_count
            }
        });

    } catch (error) {
        logger.error('获取用户统计失败:', error);
        res.status(500).json({ error: '服务器内部错误' });
    }
});

// 删除用户账户
router.delete('/account', [
    authenticateToken,
    body('password').notEmpty(),
    body('confirmation').equals('DELETE_MY_ACCOUNT')
], async (req, res) => {
    try {
        const errors = validationResult(req);
        if (!errors.isEmpty()) {
            return res.status(400).json({
                error: '确认信息不正确',
                details: errors.array()
            });
        }

        const { password } = req.body;

        // 验证密码
        const users = await executeQuery(
            'SELECT password_hash FROM users WHERE id = ?',
            [req.user.userId]
        );

        if (users.length === 0) {
            return res.status(404).json({ error: '用户不存在' });
        }

        const isValidPassword = await bcrypt.compare(password, users[0].password_hash);
        if (!isValidPassword) {
            logger.security('Invalid account deletion attempt', {
                userId: req.user.userId,
                ip: req.ip,
                userAgent: req.get('User-Agent')
            });
            return res.status(401).json({ error: '密码错误' });
        }

        // 检查是否有活跃会话
        const activeSessions = await executeQuery(
            'SELECT COUNT(*) as count FROM sessions WHERE user_id = ? AND status = "active"',
            [req.user.userId]
        );

        if (activeSessions[0].count > 0) {
            return res.status(400).json({
                error: '请先结束所有活跃会话后再删除账户',
                active_sessions: activeSessions[0].count
            });
        }

        // 检查余额
        const userInfo = await executeQuery(
            'SELECT balance FROM users WHERE id = ?',
            [req.user.userId]
        );

        if (userInfo[0].balance > 0) {
            return res.status(400).json({
                error: '账户还有余额，请先联系客服处理余额退款',
                balance: parseFloat(userInfo[0].balance)
            });
        }

        // 软删除用户（保留数据但标记为已删除）
        await executeQuery(
            'UPDATE users SET status = "deleted", updated_at = CURRENT_TIMESTAMP WHERE id = ?',
            [req.user.userId]
        );

        // 清除缓存
        await deleteCache(`user:${req.user.userId}`);

        logger.audit('ACCOUNT_DELETED', req.user.userId, {
            ip: req.ip,
            userAgent: req.get('User-Agent')
        });

        res.json({ message: '账户已成功删除' });

    } catch (error) {
        logger.error('删除用户账户失败:', error);
        res.status(500).json({ error: '服务器内部错误' });
    }
});

module.exports = router;