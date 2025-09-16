const jwt = require('jsonwebtoken');
const { getCache, setCache } = require('../config/redis');
const { executeQuery } = require('../config/database');
const { logger } = require('../utils/logger');

// JWT验证中间件
async function authenticateToken(req, res, next) {
    try {
        const authHeader = req.headers['authorization'];
        const token = authHeader && authHeader.split(' ')[1];

        if (!token) {
            return res.status(401).json({ error: '访问令牌缺失' });
        }

        // 验证JWT
        const decoded = jwt.verify(token, process.env.JWT_SECRET);

        // 尝试从缓存获取用户信息
        let userInfo = await getCache(`user:${decoded.userId}`);

        if (!userInfo) {
            // 缓存中没有，从数据库获取
            const users = await executeQuery(
                'SELECT id, username, email, balance, status FROM users WHERE id = ?',
                [decoded.userId]
            );

            if (users.length === 0) {
                return res.status(401).json({ error: '用户不存在' });
            }

            userInfo = users[0];

            // 缓存用户信息
            await setCache(`user:${decoded.userId}`, userInfo, 3600);
        }

        // 检查用户状态
        if (userInfo.status !== 'active') {
            return res.status(403).json({ error: '账户已被暂停或删除' });
        }

        req.user = {
            userId: userInfo.id,
            username: userInfo.username,
            email: userInfo.email,
            balance: userInfo.balance
        };

        next();
    } catch (error) {
        if (error.name === 'JsonWebTokenError') {
            return res.status(401).json({ error: '无效的访问令牌' });
        } else if (error.name === 'TokenExpiredError') {
            return res.status(401).json({ error: '访问令牌已过期' });
        }

        logger.error('Token验证失败:', error);
        res.status(500).json({ error: '服务器内部错误' });
    }
}

// 管理员权限验证
async function requireAdmin(req, res, next) {
    try {
        // 检查用户是否为管理员
        const adminUsers = await executeQuery(
            'SELECT id FROM users WHERE id = ? AND username IN (?, ?)',
            [req.user.userId, 'admin', 'administrator']
        );

        if (adminUsers.length === 0) {
            return res.status(403).json({ error: '需要管理员权限' });
        }

        next();
    } catch (error) {
        logger.error('管理员权限验证失败:', error);
        res.status(500).json({ error: '服务器内部错误' });
    }
}

// 检查用户余额
async function checkBalance(minBalance = 0) {
    return async (req, res, next) => {
        try {
            if (req.user.balance < minBalance) {
                return res.status(402).json({
                    error: '余额不足',
                    currentBalance: req.user.balance,
                    requiredBalance: minBalance
                });
            }
            next();
        } catch (error) {
            logger.error('余额检查失败:', error);
            res.status(500).json({ error: '服务器内部错误' });
        }
    };
}

module.exports = {
    authenticateToken,
    requireAdmin,
    checkBalance
};