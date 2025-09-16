const mysql = require('mysql2/promise');
const { logger } = require('../utils/logger');

let pool = null;

const dbConfig = {
    host: process.env.MYSQL_HOST || 'localhost',
    port: process.env.MYSQL_PORT || 3306,
    user: process.env.MYSQL_USER,
    password: process.env.MYSQL_PASSWORD,
    database: process.env.MYSQL_DATABASE,
    charset: 'utf8mb4',
    timezone: '+08:00',
    connectionLimit: 20,
    acquireTimeout: 60000,
    timeout: 60000,
    reconnect: true
};

async function connectDatabase() {
    try {
        pool = mysql.createPool(dbConfig);

        // 测试连接
        const connection = await pool.getConnection();
        await connection.ping();
        connection.release();

        logger.info('✅ MySQL数据库连接成功', {
            host: dbConfig.host,
            database: dbConfig.database
        });

        return pool;
    } catch (error) {
        logger.error('❌ MySQL数据库连接失败:', error);
        throw error;
    }
}

function getDatabase() {
    if (!pool) {
        throw new Error('数据库未初始化，请先调用connectDatabase()');
    }
    return pool;
}

async function executeQuery(sql, params = []) {
    try {
        const [rows] = await pool.execute(sql, params);
        return rows;
    } catch (error) {
        logger.error('数据库查询错误:', {
            sql: sql.substring(0, 100),
            error: error.message
        });
        throw error;
    }
}

async function executeTransaction(queries) {
    const connection = await pool.getConnection();
    await connection.beginTransaction();

    try {
        const results = [];
        for (const { sql, params } of queries) {
            const [result] = await connection.execute(sql, params);
            results.push(result);
        }

        await connection.commit();
        connection.release();
        return results;
    } catch (error) {
        await connection.rollback();
        connection.release();
        throw error;
    }
}

module.exports = {
    connectDatabase,
    getDatabase,
    executeQuery,
    executeTransaction
};