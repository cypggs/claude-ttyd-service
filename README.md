# Claude Code Terminal Service

## 🚀 项目概述

Claude Code Terminal Service 是一个基于 Docker 的商业化服务，为用户提供按时间计费的 Claude Code 网页终端访问。该服务将 ttyd 与 Claude Code 完美集成，为付费客户提供安全、便捷的 AI 辅助编程环境。

### ✨ 核心特性

- 🐳 **容器化部署** - 基于 Docker 的微服务架构，易于部署和维护
- 🔐 **用户认证** - JWT 认证系统，支持用户注册、登录和权限管理
- 💰 **按时间计费** - 精确的分钟级计费系统，支持多种支付方式
- 🛡️ **安全隔离** - 每个用户会话运行在独立的 Docker 容器中
- 📊 **实时监控** - 完整的日志记录和系统监控
- 🌐 **Web 管理界面** - 用户友好的控制台，支持会话管理和账单查看
- 🔄 **自动化运维** - 自动清理过期会话和系统维护

## 📋 系统要求

### 硬件要求
- **CPU**: 最低 4核，推荐 8核+
- **内存**: 最低 8GB，推荐 16GB+
- **存储**: SSD 100GB+
- **网络**: 稳定的互联网连接

### 软件要求
- **操作系统**: Ubuntu 20.04+ / CentOS 8+
- **Docker**: 20.10+
- **Docker Compose**: 2.0+
- **域名**: 配置 SSL 证书

### 必需的第三方服务
- **Claude API Key**: Anthropic Claude API 访问密钥
- **MySQL 服务器**: 数据库连接信息
- **SSL 证书**: Let's Encrypt 或购买的证书
- **支付网关**: (可选) Stripe、PayPal 等

## 🚀 快速开始

### 1. 克隆项目

```bash
git clone <repository-url>
cd claude-ttyd-service
```

### 2. 配置环境变量

```bash
cp .env.example .env
vim .env
```

**必须配置的环境变量:**

```bash
# 数据库配置
MYSQL_ROOT_PASSWORD=your_strong_root_password_here
MYSQL_USER=claude_ttyd_user
MYSQL_PASSWORD=your_strong_mysql_password_here

# Redis配置
REDIS_PASSWORD=your_strong_redis_password_here

# JWT密钥（至少32个字符）
JWT_SECRET=your_super_secret_jwt_key_minimum_32_characters

# Claude API配置
CLAUDE_API_KEY=your_claude_api_key_here

# 应用配置
DOMAIN=your-domain.com
PRICING_PER_MINUTE=0.15
```

### 3. 部署服务

```bash
# 初始化并启动服务
./deploy.sh init
```

部署脚本会自动：
- 检查系统要求
- 构建 Docker 镜像
- 初始化数据库
- 生成 SSL 证书（开发用）
- 启动所有服务

### 4. 访问服务

部署完成后，您可以通过以下地址访问：

- **Web 界面**: https://your-domain.com
- **API 接口**: https://your-domain.com/api
- **健康检查**: http://localhost:3000/health

**默认管理员账户**: `admin` / `admin123456`

## 🎯 使用指南

### 用户注册和登录

1. 访问 Web 界面
2. 点击「注册」创建新账户
3. 填写用户名、邮箱和密码
4. （可选）配置 Claude API Key
5. 登录后即可使用服务

### 创建终端会话

1. 登录后点击「创建新会话」
2. 确认账户余额充足
3. 点击「创建会话」按钮
4. 系统会分配一个独立的终端环境
5. 点击「打开终端」开始使用

### 账户充值

1. 进入「账单管理」页面
2. 点击「充值」按钮
3. 选择充值金额和支付方式
4. 完成支付后余额会自动更新

### 会话管理

- **查看会话**: 在「会话管理」页面查看所有会话历史
- **结束会话**: 点击「结束会话」按钮停止计费
- **延长会话**: 为活跃会话增加使用时间
- **会话超时**: 系统会自动清理超时的会话

## 🛠️ 管理指南

### 部署脚本命令

```bash
./deploy.sh init      # 初始化项目（首次部署）
./deploy.sh start     # 启动所有服务
./deploy.sh stop      # 停止所有服务
./deploy.sh restart   # 重启所有服务
./deploy.sh update    # 更新服务
./deploy.sh logs      # 查看日志
./deploy.sh status    # 显示服务状态
./deploy.sh backup    # 创建数据库备份
```

### 监控脚本命令

```bash
./monitoring.sh check       # 完整健康检查
./monitoring.sh services    # 检查 Docker 服务状态
./monitoring.sh api         # 检查 API 健康状态
./monitoring.sh database    # 检查数据库连接
./monitoring.sh resources   # 检查系统资源使用率
./monitoring.sh report      # 生成监控报告
```

### 设置定时监控

```bash
# 添加到 crontab
crontab -e

# 每5分钟检查一次系统健康状态
*/5 * * * * /path/to/monitoring.sh check

# 每天凌晨创建数据库备份
0 2 * * * /path/to/deploy.sh backup
```

### 查看日志

```bash
# 查看所有服务日志
./deploy.sh logs

# 查看特定服务日志
./deploy.sh logs api_server
./deploy.sh logs mysql
./deploy.sh logs nginx

# 查看应用日志文件
tail -f logs/combined-$(date +%Y-%m-%d).log
tail -f logs/error-$(date +%Y-%m-%d).log
```

## 🔧 配置说明

### 价格配置

在 `.env` 文件中配置价格：

```bash
PRICING_PER_MINUTE=0.15        # 每分钟价格（美元）
DEFAULT_SESSION_TIMEOUT=3600   # 默认会话超时时间（秒）
MAX_CONCURRENT_SESSIONS=50     # 最大并发会话数
```

### SSL 证书配置

开发环境使用自签名证书，生产环境建议使用 Let's Encrypt：

```bash
# 安装 certbot
sudo apt install certbot

# 获取 SSL 证书
sudo certbot certonly --standalone -d your-domain.com

# 复制证书到项目目录
sudo cp /etc/letsencrypt/live/your-domain.com/fullchain.pem ssl/cert.pem
sudo cp /etc/letsencrypt/live/your-domain.com/privkey.pem ssl/key.pem
sudo chown $USER:$USER ssl/*.pem
```

### 支付网关集成

目前支持以下支付方式：

- **Stripe**: 配置 `STRIPE_PUBLIC_KEY` 和 `STRIPE_SECRET_KEY`
- **PayPal**: 配置相应的 PayPal API 密钥
- **支付宝**: 配置支付宝 API 密钥

### 邮件通知配置

```bash
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_USER=your_email@gmail.com
SMTP_PASSWORD=your_email_password
```

## 📈 性能优化

### 数据库优化

1. **索引优化**: 数据库已预设关键索引
2. **连接池**: MySQL 连接池配置为 20 个连接
3. **定期清理**: 自动清理过期数据

### 缓存优化

1. **Redis 缓存**: 用户信息和会话状态缓存
2. **Nginx 缓存**: 静态资源缓存
3. **应用缓存**: API 响应缓存

### 容器资源限制

每个 ttyd 容器默认限制：
- **内存**: 1GB
- **CPU**: 0.5 核心
- **网络**: 隔离的 Docker 网络

## 🔒 安全最佳实践

### 网络安全

- ✅ 强制 HTTPS 访问
- ✅ Docker 容器网络隔离
- ✅ 防火墙配置
- ✅ 请求频率限制

### 数据安全

- ✅ 用户密码 BCrypt 加密
- ✅ API 密钥 AES 加密存储
- ✅ 数据库连接加密
- ✅ 敏感信息环境变量管理

### 访问控制

- ✅ JWT Token 认证
- ✅ 会话超时控制
- ✅ 用户权限分级
- ✅ API 频率限制

## 🚨 故障排除

### 常见问题

**1. Docker 服务启动失败**
```bash
# 检查 Docker 服务状态
sudo systemctl status docker

# 重启 Docker 服务
sudo systemctl restart docker

# 检查端口占用
sudo netstat -tlnp | grep :80
```

**2. 数据库连接失败**
```bash
# 检查 MySQL 容器状态
docker-compose ps mysql

# 查看 MySQL 日志
docker-compose logs mysql

# 手动连接测试
docker-compose exec mysql mysql -u root -p
```

**3. API 服务不响应**
```bash
# 检查 API 服务日志
docker-compose logs api_server

# 检查健康状态
curl http://localhost:3000/health

# 重启 API 服务
docker-compose restart api_server
```

**4. 会话创建失败**
```bash
# 检查 Docker 守护进程
docker ps

# 检查网络配置
docker network ls

# 检查镜像是否存在
docker images | grep claude_ttyd_base
```

### 日志分析

重要日志文件位置：
- 应用日志: `logs/combined-YYYY-MM-DD.log`
- 错误日志: `logs/error-YYYY-MM-DD.log`
- 安全日志: `logs/security-YYYY-MM-DD.log`
- Nginx 日志: `logs/nginx/access.log`

### 性能调优

如果遇到性能问题：

1. **增加资源限制**
```bash
# 修改 docker-compose.yml 中的资源限制
services:
  api_server:
    deploy:
      resources:
        limits:
          memory: 2G
          cpus: '1.0'
```

2. **数据库优化**
```sql
-- 查看慢查询
SHOW FULL PROCESSLIST;

-- 优化表
OPTIMIZE TABLE sessions;
OPTIMIZE TABLE billing_records;
```

3. **缓存清理**
```bash
# 清理 Redis 缓存
docker-compose exec redis redis-cli FLUSHALL

# 重启服务
./deploy.sh restart
```

## 📞 技术支持

### 获取帮助

- 📖 **文档**: 查看本 README 文件
- 🐛 **问题报告**: 创建 GitHub Issue
- 💬 **技术讨论**: 参与项目讨论

### 贡献指南

欢迎贡献代码和建议：

1. Fork 项目
2. 创建功能分支
3. 提交更改
4. 创建 Pull Request

### 版本历史

- **v1.0.0** - 初始版本
  - 基础功能实现
  - Docker 容器化
  - 用户认证和计费系统

## 📄 许可证

本项目采用 MIT 许可证。详见 [LICENSE](LICENSE) 文件。

## 🙏 致谢

感谢以下开源项目：

- [ttyd](https://github.com/tsl0922/ttyd) - 网页终端服务
- [Docker](https://www.docker.com/) - 容器化平台
- [Express.js](https://expressjs.com/) - Web 应用框架
- [MySQL](https://www.mysql.com/) - 数据库系统
- [Redis](https://redis.io/) - 缓存系统
- [Nginx](https://nginx.org/) - Web 服务器

---

**快速部署，立即体验 Claude Code Terminal Service！**

如需技术支持，请查看故障排除部分或联系技术团队。