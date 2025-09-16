# Claude Code + ttyd 商业化服务架构方案

## 1. 项目概述

本项目旨在构建一个基于 Docker 的 ttyd + Claude Code 集成服务，为付费客户提供按时间收费的网页终端访问服务。

### 1.1 核心特性
- 容器化部署，易于安装和维护
- 用户认证和访问控制
- 按时间计费系统
- 安全隔离的用户会话
- Web 管理界面
- 自动化会话管理

### 1.2 技术栈
- **容器化**: Docker + Docker Compose
- **Web服务器**: Nginx (反向代理 + SSL)
- **后端服务**: Node.js + Express
- **数据库**: MySQL
- **终端服务**: ttyd
- **AI服务**: Claude Code API
- **前端**: HTML5 + JavaScript + Bootstrap
- **认证**: JWT Token
- **支付**: 集成支付网关（可选）

## 2. 系统架构

```
                           Internet
                              |
                    [SSL证书 + 域名]
                              |
                    ┌─────────────────┐
                    │   Load Balancer  │
                    │    (Nginx)      │
                    └─────────────────┘
                              |
                    ┌─────────────────┐
                    │   Web Gateway   │
                    │   (API Server)  │
                    └─────────────────┘
                              |
            ┌─────────────────┼─────────────────┐
            │                 │                 │
    ┌──────────────┐ ┌──────────────┐ ┌──────────────┐
    │   用户管理    │ │   会话管理    │ │   计费系统    │
    │   Service    │ │   Service    │ │   Service    │
    └──────────────┘ └──────────────┘ └──────────────┘
            │                 │                 │
            └─────────────────┼─────────────────┘
                              │
                    ┌─────────────────┐
                    │     MySQL       │
                    │   (主数据库)     │
                    └─────────────────┘
                              |
                    ┌─────────────────┐
                    │   Docker Pool   │
                    │ (ttyd容器池)     │
                    └─────────────────┘
```

## 3. 核心服务模块

### 3.1 用户管理服务
- 用户注册/登录
- 账户余额管理
- 使用历史记录
- API密钥管理

### 3.2 会话管理服务
- Docker容器创建/销毁
- ttyd实例管理
- 会话状态监控
- 超时自动清理

### 3.3 计费系统
- 时间计费逻辑
- 余额扣费
- 账单生成
- 支付集成

### 3.4 安全管理
- JWT认证
- 容器隔离
- 网络安全策略
- 访问日志

## 4. 数据库设计

### 4.1 用户表 (users)
```sql
CREATE TABLE users (
    id INT PRIMARY KEY AUTO_INCREMENT,
    username VARCHAR(50) UNIQUE NOT NULL,
    email VARCHAR(100) UNIQUE NOT NULL,
    password_hash VARCHAR(255) NOT NULL,
    balance DECIMAL(10,2) DEFAULT 0.00,
    claude_api_key VARCHAR(255),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    status ENUM('active', 'suspended', 'deleted') DEFAULT 'active'
);
```

### 4.2 会话表 (sessions)
```sql
CREATE TABLE sessions (
    id VARCHAR(36) PRIMARY KEY,
    user_id INT NOT NULL,
    container_id VARCHAR(64),
    ttyd_port INT,
    start_time TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    end_time TIMESTAMP NULL,
    status ENUM('active', 'ended', 'expired') DEFAULT 'active',
    cost DECIMAL(8,2) DEFAULT 0.00,
    FOREIGN KEY (user_id) REFERENCES users(id)
);
```

### 4.3 计费记录表 (billing_records)
```sql
CREATE TABLE billing_records (
    id INT PRIMARY KEY AUTO_INCREMENT,
    user_id INT NOT NULL,
    session_id VARCHAR(36),
    amount DECIMAL(8,2) NOT NULL,
    description VARCHAR(255),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id),
    FOREIGN KEY (session_id) REFERENCES sessions(id)
);
```

## 5. 部署要求

### 5.1 硬件要求
- **CPU**: 最低 4核，推荐 8核+
- **内存**: 最低 8GB，推荐 16GB+
- **存储**: SSD 100GB+
- **网络**: 稳定的互联网连接

### 5.2 软件要求
- **操作系统**: Ubuntu 20.04+ / CentOS 8+
- **Docker**: 20.10+
- **Docker Compose**: 2.0+
- **域名**: 配置SSL证书
- **MySQL**: 8.0+

### 5.3 必需的第三方服务
- **Claude API Key**: Anthropic Claude API访问密钥
- **MySQL服务器**: 数据库连接信息
- **SSL证书**: Let's Encrypt 或购买的证书
- **支付网关**: (可选) Stripe、PayPal等

## 6. 安全策略

### 6.1 网络安全
- 所有HTTP流量强制HTTPS
- Docker容器网络隔离
- 防火墙配置
- DDoS防护

### 6.2 数据安全
- 用户密码BCrypt加密
- API密钥AES加密存储
- 数据库连接加密
- 敏感信息环境变量管理

### 6.3 访问控制
- JWT Token认证
- 会话超时控制
- 用户权限分级
- API频率限制

## 7. 监控和日志

### 7.1 系统监控
- 容器健康检查
- 资源使用监控
- 服务可用性监控
- 数据库性能监控

### 7.2 日志管理
- 用户操作日志
- 系统错误日志
- 安全事件日志
- 性能分析日志

## 8. 扩展性设计

### 8.1 水平扩展
- 多服务器节点支持
- 负载均衡配置
- 数据库读写分离
- 缓存层引入

### 8.2 功能扩展
- 多种AI模型支持
- 团队协作功能
- API接口开放
- 插件系统

## 9. 成本分析

### 9.1 服务器成本
- 基础VPS: $50-100/月
- 高性能服务器: $200-500/月

### 9.2 第三方服务成本
- Claude API: 按使用量计费
- SSL证书: $0-200/年
- 支付处理: 2.9% + $0.30/笔

### 9.3 定价建议
- 按分钟计费: $0.10-0.20/分钟
- 包月套餐: $50-200/月
- 企业版: 定制定价

## 10. 实施时间表

### 第一阶段 (1-2周): 基础架构
- Docker环境搭建
- 数据库设计和创建
- 基础API开发

### 第二阶段 (2-3周): 核心功能
- 用户认证系统
- 会话管理系统
- ttyd集成

### 第三阶段 (1-2周): 高级功能
- 计费系统
- Web管理界面
- 安全加固

### 第四阶段 (1周): 测试和部署
- 功能测试
- 性能测试
- 生产环境部署

---

本方案提供了完整的商业化服务架构，确保安全性、可扩展性和易用性。所有代码和配置文件将在后续步骤中详细提供。