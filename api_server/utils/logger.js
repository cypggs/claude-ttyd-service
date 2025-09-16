const winston = require('winston');
const DailyRotateFile = require('winston-daily-rotate-file');
const path = require('path');

// 创建日志目录
const logDir = path.join(__dirname, '../logs');

// 定义日志级别和颜色
const logLevels = {
    error: 0,
    warn: 1,
    info: 2,
    http: 3,
    debug: 4
};

const logColors = {
    error: 'red',
    warn: 'yellow',
    info: 'green',
    http: 'magenta',
    debug: 'white'
};

winston.addColors(logColors);

// 控制台格式
const consoleFormat = winston.format.combine(
    winston.format.timestamp({ format: 'YYYY-MM-DD HH:mm:ss' }),
    winston.format.colorize({ all: true }),
    winston.format.printf(({ timestamp, level, message, ...meta }) => {
        let msg = `${timestamp} [${level}]: ${message}`;
        if (Object.keys(meta).length > 0) {
            msg += `\n${JSON.stringify(meta, null, 2)}`;
        }
        return msg;
    })
);

// 文件格式
const fileFormat = winston.format.combine(
    winston.format.timestamp({ format: 'YYYY-MM-DD HH:mm:ss' }),
    winston.format.errors({ stack: true }),
    winston.format.json()
);

// 创建传输器
const transports = [
    // 控制台输出
    new winston.transports.Console({
        level: process.env.NODE_ENV === 'production' ? 'info' : 'debug',
        format: consoleFormat
    }),

    // 错误日志文件
    new DailyRotateFile({
        filename: path.join(logDir, 'error-%DATE%.log'),
        datePattern: 'YYYY-MM-DD',
        level: 'error',
        format: fileFormat,
        maxSize: '20m',
        maxFiles: '14d',
        zippedArchive: true
    }),

    // 综合日志文件
    new DailyRotateFile({
        filename: path.join(logDir, 'combined-%DATE%.log'),
        datePattern: 'YYYY-MM-DD',
        format: fileFormat,
        maxSize: '20m',
        maxFiles: '30d',
        zippedArchive: true
    }),

    // 访问日志
    new DailyRotateFile({
        filename: path.join(logDir, 'access-%DATE%.log'),
        datePattern: 'YYYY-MM-DD',
        level: 'http',
        format: fileFormat,
        maxSize: '20m',
        maxFiles: '7d',
        zippedArchive: true
    })
];

// 创建logger实例
const logger = winston.createLogger({
    levels: logLevels,
    transports,
    exitOnError: false,
    // 未捕获异常处理
    exceptionHandlers: [
        new DailyRotateFile({
            filename: path.join(logDir, 'exceptions-%DATE%.log'),
            datePattern: 'YYYY-MM-DD',
            format: fileFormat,
            maxSize: '20m',
            maxFiles: '14d'
        })
    ],
    // 未处理的Promise拒绝
    rejectionHandlers: [
        new DailyRotateFile({
            filename: path.join(logDir, 'rejections-%DATE%.log'),
            datePattern: 'YYYY-MM-DD',
            format: fileFormat,
            maxSize: '20m',
            maxFiles: '14d'
        })
    ]
});

// 安全日志记录器
const securityLogger = winston.createLogger({
    level: 'info',
    format: fileFormat,
    transports: [
        new DailyRotateFile({
            filename: path.join(logDir, 'security-%DATE%.log'),
            datePattern: 'YYYY-MM-DD',
            maxSize: '20m',
            maxFiles: '90d',
            zippedArchive: true
        })
    ]
});

// 审计日志记录器
const auditLogger = winston.createLogger({
    level: 'info',
    format: fileFormat,
    transports: [
        new DailyRotateFile({
            filename: path.join(logDir, 'audit-%DATE%.log'),
            datePattern: 'YYYY-MM-DD',
            maxSize: '20m',
            maxFiles: '365d',
            zippedArchive: true
        })
    ]
});

// 性能日志记录器
const performanceLogger = winston.createLogger({
    level: 'info',
    format: fileFormat,
    transports: [
        new DailyRotateFile({
            filename: path.join(logDir, 'performance-%DATE%.log'),
            datePattern: 'YYYY-MM-DD',
            maxSize: '20m',
            maxFiles: '30d',
            zippedArchive: true
        })
    ]
});

// 扩展logger方法
logger.security = (message, meta = {}) => {
    const logData = {
        ...meta,
        timestamp: new Date().toISOString(),
        type: 'security'
    };
    securityLogger.info(message, logData);
};

logger.audit = (action, userId, meta = {}) => {
    const logData = {
        action,
        userId,
        ...meta,
        timestamp: new Date().toISOString(),
        type: 'audit'
    };
    auditLogger.info(action, logData);
};

logger.performance = (metric, value, meta = {}) => {
    const logData = {
        metric,
        value,
        ...meta,
        timestamp: new Date().toISOString(),
        type: 'performance'
    };
    performanceLogger.info(metric, logData);
};

// HTTP请求日志中间件
logger.httpLogger = (req, res, next) => {
    const start = Date.now();

    // 响应完成后记录
    res.on('finish', () => {
        const duration = Date.now() - start;
        const logData = {
            method: req.method,
            url: req.originalUrl,
            status: res.statusCode,
            duration: duration,
            ip: req.ip,
            userAgent: req.get('User-Agent'),
            userId: req.user?.userId || null,
            sessionId: req.sessionID || null
        };

        logger.http('HTTP Request', logData);

        // 记录慢请求
        if (duration > 5000) {
            logger.warn('Slow request detected', logData);
        }

        // 记录错误响应
        if (res.statusCode >= 400) {
            logger.warn('HTTP Error Response', logData);
        }
    });

    next();
};

// 错误日志记录器
logger.logError = (error, context = {}) => {
    const errorData = {
        message: error.message,
        stack: error.stack,
        name: error.name,
        ...context,
        timestamp: new Date().toISOString()
    };

    logger.error('Application Error', errorData);

    // 如果是安全相关错误，也记录到安全日志
    if (error.name === 'UnauthorizedError' ||
        error.message.includes('authentication') ||
        error.message.includes('authorization')) {
        logger.security('Security Error', errorData);
    }
};

// 清理旧日志文件的函数
logger.cleanup = () => {
    logger.info('Starting log cleanup process');
    // 这里可以添加额外的清理逻辑
};

module.exports = {
    logger,
    securityLogger,
    auditLogger,
    performanceLogger
};