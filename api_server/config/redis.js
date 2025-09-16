const { createClient } = require('redis');
const { logger } = require('../utils/logger');

let redisClient = null;

async function connectRedis() {
    try {
        redisClient = createClient({
            host: process.env.REDIS_HOST || 'localhost',
            port: process.env.REDIS_PORT || 6379,
            password: process.env.REDIS_PASSWORD,
            retryDelayOnFailover: 100,
            maxRetriesPerRequest: 3
        });

        redisClient.on('error', (err) => {
            logger.error('Redis连接错误:', err);
        });

        redisClient.on('connect', () => {
            logger.info('✅ Redis连接成功');
        });

        await redisClient.connect();
        return redisClient;
    } catch (error) {
        logger.error('❌ Redis连接失败:', error);
        throw error;
    }
}

function getRedisClient() {
    if (!redisClient) {
        throw new Error('Redis未初始化，请先调用connectRedis()');
    }
    return redisClient;
}

async function setCache(key, value, ttl = 3600) {
    try {
        await redisClient.setEx(key, ttl, JSON.stringify(value));
    } catch (error) {
        logger.error('Redis设置缓存失败:', error);
    }
}

async function getCache(key) {
    try {
        const value = await redisClient.get(key);
        return value ? JSON.parse(value) : null;
    } catch (error) {
        logger.error('Redis获取缓存失败:', error);
        return null;
    }
}

async function deleteCache(key) {
    try {
        await redisClient.del(key);
    } catch (error) {
        logger.error('Redis删除缓存失败:', error);
    }
}

module.exports = {
    connectRedis,
    getRedisClient,
    setCache,
    getCache,
    deleteCache
};