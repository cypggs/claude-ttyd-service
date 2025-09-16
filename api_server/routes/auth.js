const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { body, validationResult } = require('express-validator');
const { executeQuery } = require('../config/database');
const { setCache, deleteCache } = require('../config/redis');
const { logger } = require('../utils/logger');
const { authenticateToken } = require('../middleware/auth');

const router = express.Router();

// 用户注册
router.post('/register', [
    body('username').isLength({ min: 3, max: 20 }).matches(/^[a-zA-Z0-9_]+$/),
    body('email').isEmail().normalizeEmail(),
    body('password').isLength({ min: 8 }).matches(/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)/),
    body('claude_api_key').optional().isLength({ min: 20 }),
    body('anthropic_base_url').optional().isURL()
], async (req, res) => {
    try {
        const errors = validationResult(req);
        if (!errors.isEmpty()) {
            return res.status(400).json({
                error: '输入数据不合法',
                details: errors.array()
            });
        }

        const { username, email, password, claude_api_key, anthropic_base_url } = req.body;

        // 检查用户是否已存在
        const existingUser = await executeQuery(
            'SELECT id FROM users WHERE username = ? OR email = ?',
            [username, email]
        );

        if (existingUser.length > 0) {
            return res.status(409).json({ error: '用户名或邮箱已存在' });
        }

        // 加密密码
        const saltRounds = 12;
        const passwordHash = await bcrypt.hash(password, saltRounds);

        // 创建用户
        const result = await executeQuery(
            `INSERT INTO users (username, email, password_hash, claude_api_key, anthropic_base_url, balance)
             VALUES (?, ?, ?, ?, ?, 0.00)`,
            [username, email, passwordHash, claude_api_key || null, anthropic_base_url || null]
        );

        logger.info('新用户注册成功', {
            userId: result.insertId,
            username,
            email
        });

        res.status(201).json({
            message: '注册成功',
            user: {
                id: result.insertId,
                username,
                email,
                balance: 0.00
            }
        });

    } catch (error) {
        logger.error('用户注册失败:', error);
        res.status(500).json({ error: '服务器内部错误' });
    }
});

// 用户登录
router.post('/login', [
    body('username').notEmpty(),
    body('password').notEmpty()
], async (req, res) => {
    try {
        const errors = validationResult(req);
        if (!errors.isEmpty()) {
            return res.status(400).json({ error: '用户名和密码不能为空' });
        }

        const { username, password } = req.body;

        // 查找用户
        const users = await executeQuery(
            'SELECT * FROM users WHERE username = ? OR email = ?',
            [username, username]
        );

        if (users.length === 0) {
            return res.status(401).json({ error: '用户名或密码错误' });
        }

        const user = users[0];

        // 检查账户状态
        if (user.status !== 'active') {
            return res.status(403).json({ error: '账户已被暂停或删除' });
        }

        // 验证密码
        const isValidPassword = await bcrypt.compare(password, user.password_hash);
        if (!isValidPassword) {
            return res.status(401).json({ error: '用户名或密码错误' });
        }

        // 生成JWT token
        const token = jwt.sign(
            {
                userId: user.id,
                username: user.username,
                email: user.email
            },
            process.env.JWT_SECRET,
            { expiresIn: '24h' }
        );

        // 缓存用户信息
        await setCache(`user:${user.id}`, {
            id: user.id,
            username: user.username,
            email: user.email,
            balance: user.balance,
            status: user.status
        }, 3600);

        // 更新最后登录时间
        await executeQuery(
            'UPDATE users SET updated_at = CURRENT_TIMESTAMP WHERE id = ?',
            [user.id]
        );

        logger.info('用户登录成功', {
            userId: user.id,
            username: user.username,
            ip: req.ip
        });

        res.json({
            message: '登录成功',
            token,
            user: {
                id: user.id,
                username: user.username,
                email: user.email,
                balance: user.balance,
                claude_api_key: !!user.claude_api_key
            }
        });

    } catch (error) {
        logger.error('用户登录失败:', error);
        res.status(500).json({ error: '服务器内部错误' });
    }
});

// 用户登出
router.post('/logout', authenticateToken, async (req, res) => {
    try {
        // 删除用户缓存
        await deleteCache(`user:${req.user.userId}`);

        logger.info('用户登出成功', {
            userId: req.user.userId,
            username: req.user.username
        });

        res.json({ message: '登出成功' });
    } catch (error) {
        logger.error('用户登出失败:', error);
        res.status(500).json({ error: '服务器内部错误' });
    }
});

// 验证token有效性
router.get('/verify', authenticateToken, (req, res) => {
    res.json({
        valid: true,
        user: {
            id: req.user.userId,
            username: req.user.username,
            email: req.user.email
        }
    });
});

// 刷新token
router.post('/refresh', authenticateToken, async (req, res) => {
    try {
        const newToken = jwt.sign(
            {
                userId: req.user.userId,
                username: req.user.username,
                email: req.user.email
            },
            process.env.JWT_SECRET,
            { expiresIn: '24h' }
        );

        res.json({
            message: 'Token刷新成功',
            token: newToken
        });
    } catch (error) {
        logger.error('Token刷新失败:', error);
        res.status(500).json({ error: '服务器内部错误' });
    }
});

module.exports = router;