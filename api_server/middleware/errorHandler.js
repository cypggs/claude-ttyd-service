const { logger } = require('../utils/logger');

// 全局错误处理中间件
function errorHandler(error, req, res, next) {
    // 记录错误到日志
    const errorContext = {
        method: req.method,
        url: req.originalUrl,
        ip: req.ip,
        userAgent: req.get('User-Agent'),
        userId: req.user?.userId || null,
        sessionId: req.sessionID || null,
        body: req.body || {},
        query: req.query || {},
        params: req.params || {}
    };

    logger.logError(error, errorContext);

    // 根据错误类型返回相应的响应
    let statusCode = 500;
    let message = '服务器内部错误';
    let code = 'INTERNAL_ERROR';

    // JWT错误
    if (error.name === 'JsonWebTokenError') {
        statusCode = 401;
        message = '无效的访问令牌';
        code = 'INVALID_TOKEN';
    } else if (error.name === 'TokenExpiredError') {
        statusCode = 401;
        message = '访问令牌已过期';
        code = 'EXPIRED_TOKEN';
    }
    // 验证错误
    else if (error.name === 'ValidationError') {
        statusCode = 400;
        message = '输入数据验证失败';
        code = 'VALIDATION_ERROR';
    }
    // 数据库错误
    else if (error.code === 'ER_DUP_ENTRY') {
        statusCode = 409;
        message = '数据已存在';
        code = 'DUPLICATE_ENTRY';
    } else if (error.code && error.code.startsWith('ER_')) {
        statusCode = 500;
        message = '数据库操作失败';
        code = 'DATABASE_ERROR';
    }
    // Docker错误
    else if (error.message && error.message.includes('Docker')) {
        statusCode = 503;
        message = '容器服务暂时不可用';
        code = 'CONTAINER_ERROR';
    }
    // 网络错误
    else if (error.code === 'ECONNREFUSED' || error.code === 'ENOTFOUND') {
        statusCode = 503;
        message = '外部服务连接失败';
        code = 'SERVICE_UNAVAILABLE';
    }
    // 权限错误
    else if (error.name === 'ForbiddenError' || error.message.includes('permission')) {
        statusCode = 403;
        message = '权限不足';
        code = 'FORBIDDEN';
    }
    // 自定义业务错误
    else if (error.statusCode && error.message) {
        statusCode = error.statusCode;
        message = error.message;
        code = error.code || 'BUSINESS_ERROR';
    }

    // 安全敏感错误记录
    if (statusCode === 401 || statusCode === 403) {
        logger.security('Access Control Violation', {
            statusCode,
            message,
            ...errorContext
        });
    }

    // 响应格式
    const response = {
        error: message,
        code: code,
        timestamp: new Date().toISOString(),
        path: req.originalUrl
    };

    // 开发环境下包含错误堆栈
    if (process.env.NODE_ENV === 'development') {
        response.stack = error.stack;
        response.details = error.details || null;
    }

    // 添加请求ID（如果存在）
    if (req.id) {
        response.requestId = req.id;
    }

    res.status(statusCode).json(response);
}

// 404处理中间件
function notFoundHandler(req, res, next) {
    const error = new Error(`路径 ${req.originalUrl} 不存在`);
    error.statusCode = 404;
    error.code = 'NOT_FOUND';

    logger.warn('404 Not Found', {
        method: req.method,
        url: req.originalUrl,
        ip: req.ip,
        userAgent: req.get('User-Agent')
    });

    next(error);
}

// 异步错误包装器
function asyncHandler(fn) {
    return (req, res, next) => {
        Promise.resolve(fn(req, res, next)).catch(next);
    };
}

// 业务错误类
class BusinessError extends Error {
    constructor(message, statusCode = 400, code = 'BUSINESS_ERROR', details = null) {
        super(message);
        this.name = 'BusinessError';
        this.statusCode = statusCode;
        this.code = code;
        this.details = details;
    }
}

// 验证错误类
class ValidationError extends Error {
    constructor(message, field = null, value = null) {
        super(message);
        this.name = 'ValidationError';
        this.statusCode = 400;
        this.code = 'VALIDATION_ERROR';
        this.field = field;
        this.value = value;
    }
}

// 权限错误类
class ForbiddenError extends Error {
    constructor(message = '权限不足') {
        super(message);
        this.name = 'ForbiddenError';
        this.statusCode = 403;
        this.code = 'FORBIDDEN';
    }
}

// 未授权错误类
class UnauthorizedError extends Error {
    constructor(message = '未授权访问') {
        super(message);
        this.name = 'UnauthorizedError';
        this.statusCode = 401;
        this.code = 'UNAUTHORIZED';
    }
}

// 资源不存在错误类
class NotFoundError extends Error {
    constructor(message = '资源不存在') {
        super(message);
        this.name = 'NotFoundError';
        this.statusCode = 404;
        this.code = 'NOT_FOUND';
    }
}

// 冲突错误类
class ConflictError extends Error {
    constructor(message = '资源冲突') {
        super(message);
        this.name = 'ConflictError';
        this.statusCode = 409;
        this.code = 'CONFLICT';
    }
}

// 服务不可用错误类
class ServiceUnavailableError extends Error {
    constructor(message = '服务暂时不可用') {
        super(message);
        this.name = 'ServiceUnavailableError';
        this.statusCode = 503;
        this.code = 'SERVICE_UNAVAILABLE';
    }
}

module.exports = {
    errorHandler,
    notFoundHandler,
    asyncHandler,
    BusinessError,
    ValidationError,
    ForbiddenError,
    UnauthorizedError,
    NotFoundError,
    ConflictError,
    ServiceUnavailableError
};