const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const session = require('express-session');
const RedisStore = require('connect-redis').default;
require('dotenv').config();

const { logger } = require('./utils/logger');
const { connectDatabase } = require('./config/database');
const { connectRedis } = require('./config/redis');
const authRoutes = require('./routes/auth');
const userRoutes = require('./routes/users');
const sessionRoutes = require('./routes/sessions');
const billingRoutes = require('./routes/billing');
const adminRoutes = require('./routes/admin');
const { errorHandler } = require('./middleware/errorHandler');
const { setupCleanupJobs } = require('./services/cleanup');

const app = express();
const PORT = process.env.PORT || 3000;

async function startServer() {
    try {
        // 连接数据库和Redis
        await connectDatabase();
        const redisClient = await connectRedis();

        // 安全中间件
        app.use(helmet({
            contentSecurityPolicy: {
                directives: {
                    defaultSrc: ["'self'"],
                    scriptSrc: ["'self'", "'unsafe-inline'"],
                    styleSrc: ["'self'", "'unsafe-inline'"],
                    imgSrc: ["'self'", "data:", "https:"],
                    connectSrc: ["'self'", "ws:", "wss:"]
                }
            }
        }));

        // CORS配置
        app.use(cors({
            origin: process.env.NODE_ENV === 'production'
                ? [`https://${process.env.DOMAIN}`, `https://www.${process.env.DOMAIN}`]
                : ['http://localhost:3000', 'http://localhost:8080'],
            credentials: true
        }));

        // 请求限制
        const limiter = rateLimit({
            windowMs: 15 * 60 * 1000, // 15分钟
            max: 100, // 限制每个IP 15分钟内最多100个请求
            message: { error: '请求过于频繁，请稍后再试' }
        });
        app.use('/api/', limiter);

        // 会话配置
        app.use(session({
            store: new RedisStore({ client: redisClient }),
            secret: process.env.JWT_SECRET,
            resave: false,
            saveUninitialized: false,
            cookie: {
                secure: process.env.NODE_ENV === 'production',
                httpOnly: true,
                maxAge: 24 * 60 * 60 * 1000 // 24小时
            }
        }));

        // 解析请求体
        app.use(express.json({ limit: '10mb' }));
        app.use(express.urlencoded({ extended: true, limit: '10mb' }));

        // 请求日志
        app.use((req, res, next) => {
            logger.info(`${req.method} ${req.path}`, {
                ip: req.ip,
                userAgent: req.get('User-Agent'),
                sessionId: req.sessionID
            });
            next();
        });

        // 健康检查
        app.get('/health', (req, res) => {
            res.json({
                status: 'ok',
                timestamp: new Date().toISOString(),
                uptime: process.uptime()
            });
        });

        // API路由
        app.use('/api/auth', authRoutes);
        app.use('/api/users', userRoutes);
        app.use('/api/sessions', sessionRoutes);
        app.use('/api/billing', billingRoutes);
        app.use('/api/admin', adminRoutes);

        // 静态文件
        app.use(express.static('public'));

        // 404处理
        app.use('*', (req, res) => {
            res.status(404).json({ error: '接口不存在' });
        });

        // 错误处理
        app.use(errorHandler);

        // 启动清理任务
        setupCleanupJobs();

        app.listen(PORT, '0.0.0.0', () => {
            logger.info(`🚀 Claude TTY API服务器启动成功`, {
                port: PORT,
                env: process.env.NODE_ENV,
                pid: process.pid
            });
        });

    } catch (error) {
        logger.error('服务器启动失败:', error);
        process.exit(1);
    }
}

// 优雅关闭
process.on('SIGTERM', () => {
    logger.info('收到SIGTERM信号，开始优雅关闭...');
    process.exit(0);
});

process.on('SIGINT', () => {
    logger.info('收到SIGINT信号，开始优雅关闭...');
    process.exit(0);
});

// 启动服务器
startServer();