-- Claude TTY Service 数据库初始化脚本

-- 创建数据库（如果不存在）
CREATE DATABASE IF NOT EXISTS claude_ttyd_db CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE claude_ttyd_db;

-- 用户表
CREATE TABLE IF NOT EXISTS users (
    id INT PRIMARY KEY AUTO_INCREMENT,
    username VARCHAR(50) UNIQUE NOT NULL,
    email VARCHAR(100) UNIQUE NOT NULL,
    password_hash VARCHAR(255) NOT NULL,
    claude_api_key TEXT NULL,
    anthropic_base_url VARCHAR(255) NULL DEFAULT 'https://api.anthropic.com',
    balance DECIMAL(10,2) DEFAULT 0.00,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    status ENUM('active', 'suspended', 'deleted') DEFAULT 'active',
    last_login_at TIMESTAMP NULL,
    login_count INT DEFAULT 0,

    INDEX idx_username (username),
    INDEX idx_email (email),
    INDEX idx_status (status),
    INDEX idx_created_at (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 会话表
CREATE TABLE IF NOT EXISTS sessions (
    id VARCHAR(36) PRIMARY KEY,
    user_id INT NOT NULL,
    container_id VARCHAR(64) NULL,
    ttyd_port INT NULL,
    start_time TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    end_time TIMESTAMP NULL,
    status ENUM('active', 'ended', 'expired') DEFAULT 'active',
    cost DECIMAL(8,2) DEFAULT 0.00,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,

    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    INDEX idx_user_id (user_id),
    INDEX idx_status (status),
    INDEX idx_start_time (start_time),
    INDEX idx_ttyd_port (ttyd_port),
    INDEX idx_container_id (container_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 计费记录表
CREATE TABLE IF NOT EXISTS billing_records (
    id INT PRIMARY KEY AUTO_INCREMENT,
    user_id INT NOT NULL,
    session_id VARCHAR(36) NULL,
    amount DECIMAL(8,2) NOT NULL,
    description VARCHAR(255) NOT NULL,
    transaction_type ENUM('charge', 'refund', 'topup', 'bonus') DEFAULT 'charge',
    payment_method VARCHAR(50) NULL,
    payment_id VARCHAR(100) NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (session_id) REFERENCES sessions(id) ON DELETE SET NULL,
    INDEX idx_user_id (user_id),
    INDEX idx_session_id (session_id),
    INDEX idx_created_at (created_at),
    INDEX idx_transaction_type (transaction_type)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 用户配置表
CREATE TABLE IF NOT EXISTS user_settings (
    id INT PRIMARY KEY AUTO_INCREMENT,
    user_id INT NOT NULL UNIQUE,
    default_session_timeout INT DEFAULT 3600,
    auto_extend_session BOOLEAN DEFAULT FALSE,
    notification_email BOOLEAN DEFAULT TRUE,
    notification_balance_low BOOLEAN DEFAULT TRUE,
    low_balance_threshold DECIMAL(8,2) DEFAULT 5.00,
    theme ENUM('light', 'dark', 'auto') DEFAULT 'auto',
    language VARCHAR(10) DEFAULT 'zh-CN',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,

    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- API密钥表（用于企业客户API访问）
CREATE TABLE IF NOT EXISTS api_keys (
    id INT PRIMARY KEY AUTO_INCREMENT,
    user_id INT NOT NULL,
    key_name VARCHAR(100) NOT NULL,
    api_key VARCHAR(64) UNIQUE NOT NULL,
    key_hash VARCHAR(255) NOT NULL,
    permissions JSON NULL,
    last_used_at TIMESTAMP NULL,
    expires_at TIMESTAMP NULL,
    is_active BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,

    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    INDEX idx_user_id (user_id),
    INDEX idx_api_key (api_key),
    INDEX idx_is_active (is_active)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 使用统计表
CREATE TABLE IF NOT EXISTS usage_stats (
    id INT PRIMARY KEY AUTO_INCREMENT,
    user_id INT NOT NULL,
    date DATE NOT NULL,
    sessions_count INT DEFAULT 0,
    total_duration_minutes INT DEFAULT 0,
    total_cost DECIMAL(8,2) DEFAULT 0.00,
    avg_session_duration DECIMAL(8,2) DEFAULT 0.00,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,

    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    UNIQUE KEY unique_user_date (user_id, date),
    INDEX idx_user_id (user_id),
    INDEX idx_date (date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 系统配置表
CREATE TABLE IF NOT EXISTS system_config (
    id INT PRIMARY KEY AUTO_INCREMENT,
    config_key VARCHAR(100) UNIQUE NOT NULL,
    config_value TEXT NOT NULL,
    description VARCHAR(255) NULL,
    is_public BOOLEAN DEFAULT FALSE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,

    INDEX idx_config_key (config_key),
    INDEX idx_is_public (is_public)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 审计日志表
CREATE TABLE IF NOT EXISTS audit_logs (
    id INT PRIMARY KEY AUTO_INCREMENT,
    user_id INT NULL,
    action VARCHAR(100) NOT NULL,
    resource_type VARCHAR(50) NULL,
    resource_id VARCHAR(100) NULL,
    details JSON NULL,
    ip_address VARCHAR(45) NULL,
    user_agent TEXT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL,
    INDEX idx_user_id (user_id),
    INDEX idx_action (action),
    INDEX idx_created_at (created_at),
    INDEX idx_resource (resource_type, resource_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 插入默认系统配置
INSERT IGNORE INTO system_config (config_key, config_value, description, is_public) VALUES
('pricing_per_minute', '0.15', '每分钟价格（美元）', TRUE),
('max_concurrent_sessions', '50', '最大并发会话数', TRUE),
('default_session_timeout', '3600', '默认会话超时时间（秒）', TRUE),
('min_balance_threshold', '1.00', '最小余额阈值', TRUE),
('max_session_duration', '14400', '最大会话持续时间（秒）', TRUE),
('maintenance_mode', 'false', '维护模式开关', FALSE),
('registration_enabled', 'true', '注册功能开关', TRUE),
('email_verification_required', 'false', '邮箱验证要求', FALSE);

-- 创建默认管理员用户（密码: admin123456）
INSERT IGNORE INTO users (username, email, password_hash, balance, status) VALUES
('admin', 'admin@example.com', '$2a$12$LQv3c1yqBWVHxkd0LHAkCOYz6TtxMQJqhN8/TqyWNdxN8pqS8dP2K', 1000.00, 'active');

-- 为管理员用户创建默认设置
INSERT IGNORE INTO user_settings (user_id, low_balance_threshold)
SELECT id, 10.00 FROM users WHERE username = 'admin';

-- 创建视图：用户会话统计
CREATE OR REPLACE VIEW user_session_stats AS
SELECT
    u.id as user_id,
    u.username,
    u.email,
    u.balance,
    COUNT(s.id) as total_sessions,
    COUNT(CASE WHEN s.status = 'active' THEN 1 END) as active_sessions,
    COALESCE(SUM(s.cost), 0) as total_spent,
    COALESCE(AVG(TIMESTAMPDIFF(MINUTE, s.start_time, s.end_time)), 0) as avg_duration_minutes,
    u.created_at as user_created_at,
    MAX(s.start_time) as last_session_at
FROM users u
LEFT JOIN sessions s ON u.id = s.user_id
WHERE u.status = 'active'
GROUP BY u.id;

-- 创建存储过程：更新用户使用统计
DELIMITER //
CREATE PROCEDURE UpdateUserUsageStats(IN p_user_id INT, IN p_date DATE)
BEGIN
    DECLARE v_sessions_count INT DEFAULT 0;
    DECLARE v_total_duration INT DEFAULT 0;
    DECLARE v_total_cost DECIMAL(8,2) DEFAULT 0.00;
    DECLARE v_avg_duration DECIMAL(8,2) DEFAULT 0.00;

    -- 计算统计数据
    SELECT
        COUNT(*),
        COALESCE(SUM(TIMESTAMPDIFF(MINUTE, start_time, end_time)), 0),
        COALESCE(SUM(cost), 0.00)
    INTO v_sessions_count, v_total_duration, v_total_cost
    FROM sessions
    WHERE user_id = p_user_id
    AND DATE(start_time) = p_date
    AND status IN ('ended', 'expired');

    -- 计算平均时长
    IF v_sessions_count > 0 THEN
        SET v_avg_duration = v_total_duration / v_sessions_count;
    END IF;

    -- 插入或更新统计记录
    INSERT INTO usage_stats (
        user_id, date, sessions_count, total_duration_minutes,
        total_cost, avg_session_duration
    ) VALUES (
        p_user_id, p_date, v_sessions_count, v_total_duration,
        v_total_cost, v_avg_duration
    ) ON DUPLICATE KEY UPDATE
        sessions_count = v_sessions_count,
        total_duration_minutes = v_total_duration,
        total_cost = v_total_cost,
        avg_session_duration = v_avg_duration,
        updated_at = CURRENT_TIMESTAMP;
END //
DELIMITER ;

-- 创建触发器：用户最后登录时间更新
DELIMITER //
CREATE TRIGGER update_user_login
BEFORE UPDATE ON users
FOR EACH ROW
BEGIN
    IF NEW.updated_at != OLD.updated_at AND NEW.status = 'active' THEN
        SET NEW.last_login_at = CURRENT_TIMESTAMP;
        SET NEW.login_count = OLD.login_count + 1;
    END IF;
END //
DELIMITER ;

-- 创建触发器：会话结束时更新用户统计
DELIMITER //
CREATE TRIGGER session_ended_stats
AFTER UPDATE ON sessions
FOR EACH ROW
BEGIN
    IF NEW.status IN ('ended', 'expired') AND OLD.status = 'active' THEN
        CALL UpdateUserUsageStats(NEW.user_id, DATE(NEW.start_time));
    END IF;
END //
DELIMITER ;

-- 创建触发器：记录审计日志
DELIMITER //
CREATE TRIGGER audit_user_changes
AFTER UPDATE ON users
FOR EACH ROW
BEGIN
    IF NEW.balance != OLD.balance THEN
        INSERT INTO audit_logs (user_id, action, resource_type, resource_id, details)
        VALUES (NEW.id, 'BALANCE_CHANGE', 'user', NEW.id,
                JSON_OBJECT('old_balance', OLD.balance, 'new_balance', NEW.balance));
    END IF;

    IF NEW.status != OLD.status THEN
        INSERT INTO audit_logs (user_id, action, resource_type, resource_id, details)
        VALUES (NEW.id, 'STATUS_CHANGE', 'user', NEW.id,
                JSON_OBJECT('old_status', OLD.status, 'new_status', NEW.status));
    END IF;
END //
DELIMITER ;

-- 创建索引优化查询性能
CREATE INDEX idx_sessions_user_status_time ON sessions(user_id, status, start_time);
CREATE INDEX idx_billing_user_created ON billing_records(user_id, created_at);
CREATE INDEX idx_usage_stats_composite ON usage_stats(user_id, date, total_cost);

-- 设置数据库字符集
ALTER DATABASE claude_ttyd_db CHARACTER SET = utf8mb4 COLLATE = utf8mb4_unicode_ci;

-- 提交所有更改
COMMIT;