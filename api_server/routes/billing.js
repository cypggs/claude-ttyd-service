const express = require('express');
const { body, validationResult } = require('express-validator');
const { executeQuery, executeTransaction } = require('../config/database');
const { authenticateToken } = require('../middleware/auth');
const { logger } = require('../utils/logger');

const router = express.Router();

// 获取账户余额
router.get('/balance', authenticateToken, async (req, res) => {
    try {
        const users = await executeQuery(
            'SELECT balance FROM users WHERE id = ?',
            [req.user.userId]
        );

        if (users.length === 0) {
            return res.status(404).json({ error: '用户不存在' });
        }

        res.json({
            balance: parseFloat(users[0].balance),
            currency: 'USD'
        });
    } catch (error) {
        logger.error('获取余额失败:', error);
        res.status(500).json({ error: '服务器内部错误' });
    }
});

// 充值余额
router.post('/topup', [
    authenticateToken,
    body('amount').isFloat({ min: 5, max: 1000 }),
    body('payment_method').isIn(['stripe', 'paypal', 'alipay', 'manual'])
], async (req, res) => {
    try {
        const errors = validationResult(req);
        if (!errors.isEmpty()) {
            return res.status(400).json({ error: '充值金额必须在5-1000美元之间' });
        }

        const { amount, payment_method, payment_id } = req.body;

        // TODO: 这里应该集成真实的支付网关验证
        // 现在仅为演示，直接处理充值

        await executeTransaction([
            {
                sql: 'UPDATE users SET balance = balance + ? WHERE id = ?',
                params: [amount, req.user.userId]
            },
            {
                sql: `INSERT INTO billing_records (user_id, amount, description)
                      VALUES (?, ?, ?)`,
                params: [
                    req.user.userId,
                    amount,
                    `账户充值 - ${payment_method}`
                ]
            }
        ]);

        logger.info('账户充值成功', {
            userId: req.user.userId,
            amount,
            paymentMethod: payment_method
        });

        res.json({
            message: '充值成功',
            amount: amount,
            new_balance: req.user.balance + amount
        });

    } catch (error) {
        logger.error('充值失败:', error);
        res.status(500).json({ error: '充值失败' });
    }
});

// 获取账单记录
router.get('/records', authenticateToken, async (req, res) => {
    try {
        const { page = 1, limit = 20 } = req.query;
        const offset = (page - 1) * limit;

        const records = await executeQuery(
            `SELECT id, session_id, amount, description, created_at
             FROM billing_records
             WHERE user_id = ?
             ORDER BY created_at DESC
             LIMIT ? OFFSET ?`,
            [req.user.userId, parseInt(limit), parseInt(offset)]
        );

        const totalCount = await executeQuery(
            'SELECT COUNT(*) as count FROM billing_records WHERE user_id = ?',
            [req.user.userId]
        );

        res.json({
            records: records.map(record => ({
                id: record.id,
                session_id: record.session_id,
                amount: parseFloat(record.amount),
                description: record.description,
                created_at: record.created_at,
                type: record.amount > 0 ? 'topup' : 'charge'
            })),
            pagination: {
                current_page: parseInt(page),
                total_pages: Math.ceil(totalCount[0].count / limit),
                total_records: totalCount[0].count
            }
        });
    } catch (error) {
        logger.error('获取账单记录失败:', error);
        res.status(500).json({ error: '服务器内部错误' });
    }
});

// 获取使用统计
router.get('/statistics', authenticateToken, async (req, res) => {
    try {
        const { period = 'month' } = req.query;

        let dateFilter = '';
        switch (period) {
            case 'week':
                dateFilter = 'AND created_at >= DATE_SUB(NOW(), INTERVAL 1 WEEK)';
                break;
            case 'month':
                dateFilter = 'AND created_at >= DATE_SUB(NOW(), INTERVAL 1 MONTH)';
                break;
            case 'year':
                dateFilter = 'AND created_at >= DATE_SUB(NOW(), INTERVAL 1 YEAR)';
                break;
        }

        // 总支出
        const totalSpent = await executeQuery(
            `SELECT COALESCE(SUM(ABS(amount)), 0) as total
             FROM billing_records
             WHERE user_id = ? AND amount < 0 ${dateFilter}`,
            [req.user.userId]
        );

        // 总充值
        const totalTopup = await executeQuery(
            `SELECT COALESCE(SUM(amount), 0) as total
             FROM billing_records
             WHERE user_id = ? AND amount > 0 ${dateFilter}`,
            [req.user.userId]
        );

        // 会话统计
        const sessionStats = await executeQuery(
            `SELECT
                COUNT(*) as total_sessions,
                COALESCE(SUM(cost), 0) as total_cost,
                COALESCE(AVG(TIMESTAMPDIFF(MINUTE, start_time, end_time)), 0) as avg_duration
             FROM sessions
             WHERE user_id = ? AND status = 'ended' ${dateFilter.replace('created_at', 'start_time')}`,
            [req.user.userId]
        );

        res.json({
            period: period,
            total_spent: parseFloat(totalSpent[0].total),
            total_topup: parseFloat(totalTopup[0].total),
            total_sessions: sessionStats[0].total_sessions,
            total_session_cost: parseFloat(sessionStats[0].total_cost),
            average_session_duration: Math.round(sessionStats[0].avg_duration),
            current_balance: req.user.balance
        });

    } catch (error) {
        logger.error('获取使用统计失败:', error);
        res.status(500).json({ error: '服务器内部错误' });
    }
});

// 获取价格信息
router.get('/pricing', (req, res) => {
    res.json({
        per_minute: parseFloat(process.env.PRICING_PER_MINUTE) || 0.15,
        currency: 'USD',
        minimum_topup: 5,
        maximum_topup: 1000,
        packages: [
            {
                name: '基础套餐',
                minutes: 60,
                price: 9.99,
                bonus_minutes: 0
            },
            {
                name: '标准套餐',
                minutes: 300,
                price: 45.99,
                bonus_minutes: 30
            },
            {
                name: '高级套餐',
                minutes: 600,
                price: 89.99,
                bonus_minutes: 100
            },
            {
                name: '企业套餐',
                minutes: 1200,
                price: 169.99,
                bonus_minutes: 300
            }
        ]
    });
});

// 购买套餐
router.post('/package/:packageName', [
    authenticateToken,
    body('payment_method').isIn(['stripe', 'paypal', 'alipay'])
], async (req, res) => {
    try {
        const { packageName } = req.params;
        const { payment_method, payment_id } = req.body;

        // 获取套餐信息
        const packages = {
            'basic': { minutes: 60, price: 9.99, bonus: 0 },
            'standard': { minutes: 300, price: 45.99, bonus: 30 },
            'premium': { minutes: 600, price: 89.99, bonus: 100 },
            'enterprise': { minutes: 1200, price: 169.99, bonus: 300 }
        };

        const packageInfo = packages[packageName];
        if (!packageInfo) {
            return res.status(404).json({ error: '套餐不存在' });
        }

        const totalMinutes = packageInfo.minutes + packageInfo.bonus;
        const creditAmount = totalMinutes * (parseFloat(process.env.PRICING_PER_MINUTE) || 0.15);

        // TODO: 这里应该集成真实的支付网关验证
        // 现在仅为演示，直接处理购买

        await executeTransaction([
            {
                sql: 'UPDATE users SET balance = balance + ? WHERE id = ?',
                params: [creditAmount, req.user.userId]
            },
            {
                sql: `INSERT INTO billing_records (user_id, amount, description)
                      VALUES (?, ?, ?)`,
                params: [
                    req.user.userId,
                    creditAmount,
                    `购买${packageName}套餐 - ${totalMinutes}分钟`
                ]
            }
        ]);

        logger.info('套餐购买成功', {
            userId: req.user.userId,
            packageName,
            price: packageInfo.price,
            creditAmount
        });

        res.json({
            message: '套餐购买成功',
            package: packageName,
            minutes: totalMinutes,
            credit_amount: creditAmount,
            new_balance: req.user.balance + creditAmount
        });

    } catch (error) {
        logger.error('套餐购买失败:', error);
        res.status(500).json({ error: '套餐购买失败' });
    }
});

module.exports = router;