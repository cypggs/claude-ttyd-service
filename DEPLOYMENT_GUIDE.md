# Claude Code Terminal Service 部署指南

## 📋 部署前准备

### 服务器配置要求

**最低配置**:
- CPU: 4核心
- 内存: 8GB RAM
- 存储: 100GB SSD
- 带宽: 100Mbps
- 操作系统: Ubuntu 20.04+ / CentOS 8+

**推荐配置**:
- CPU: 8核心或更多
- 内存: 16GB RAM 或更多
- 存储: 500GB SSD
- 带宽: 1Gbps
- 操作系统: Ubuntu 22.04 LTS

### 必需的外部服务

1. **域名和 SSL 证书**
   - 注册域名（如：your-service.com）
   - 配置 DNS 解析到服务器 IP
   - 准备 SSL 证书（Let's Encrypt 免费证书或购买的证书）

2. **Claude API 密钥**
   - 注册 Anthropic 开发者账户
   - 获取 Claude API Key
   - 确保有足够的 API 配额

3. **支付网关账户**（可选）
   - Stripe 账户（推荐）
   - PayPal 商家账户
   - 支付宝商家账户

4. **邮件服务**（可选）
   - SMTP 服务器配置
   - 用于发送通知邮件

## 🚀 步骤1: 服务器环境准备

### 更新系统

```bash
# Ubuntu/Debian
sudo apt update && sudo apt upgrade -y

# CentOS/RHEL
sudo yum update -y
```

### 安装 Docker

```bash
# Ubuntu/Debian
curl -fsSL https://get.docker.com -o get-docker.sh
sudo sh get-docker.sh
sudo usermod -aG docker $USER

# CentOS/RHEL
sudo yum install -y yum-utils
sudo yum-config-manager --add-repo https://download.docker.com/linux/centos/docker-ce.repo
sudo yum install -y docker-ce docker-ce-cli containerd.io
sudo systemctl start docker
sudo systemctl enable docker
sudo usermod -aG docker $USER
```

### 安装 Docker Compose

```bash
sudo curl -L "https://github.com/docker/compose/releases/latest/download/docker-compose-$(uname -s)-$(uname -m)" -o /usr/local/bin/docker-compose
sudo chmod +x /usr/local/bin/docker-compose
```

### 验证安装

```bash
docker --version
docker-compose --version
docker run hello-world
```

### 配置防火墙

```bash
# Ubuntu (ufw)
sudo ufw allow 22    # SSH
sudo ufw allow 80    # HTTP
sudo ufw allow 443   # HTTPS
sudo ufw enable

# CentOS (firewalld)
sudo firewall-cmd --permanent --add-service=ssh
sudo firewall-cmd --permanent --add-service=http
sudo firewall-cmd --permanent --add-service=https
sudo firewall-cmd --reload
```

## 🚀 步骤2: 项目部署

### 获取项目代码

```bash
# 从 Git 仓库克隆（如果有）
git clone <your-repository-url>
cd claude-ttyd-service

# 或者直接创建项目目录并上传文件
mkdir claude-ttyd-service
cd claude-ttyd-service
# 将所有项目文件上传到此目录
```

### 配置环境变量

```bash
# 复制环境变量模板
cp .env.example .env

# 编辑配置文件
vim .env
```

**重要配置项说明**:

```bash
# 数据库配置 - 设置强密码
MYSQL_ROOT_PASSWORD=YourStrongRootPassword123!
MYSQL_USER=claude_ttyd_user
MYSQL_PASSWORD=YourStrongMySQLPassword123!

# Redis配置 - 设置强密码
REDIS_PASSWORD=YourStrongRedisPassword123!

# JWT密钥 - 生成随机字符串（至少32个字符）
JWT_SECRET=your_super_secret_jwt_key_minimum_32_characters_1234567890

# Claude API配置
CLAUDE_API_KEY=your_claude_api_key_from_anthropic
ANTHROPIC_BASE_URL=https://api.anthropic.com
# 或者使用第三方代理: https://api5.ai

# 域名配置
DOMAIN=your-domain.com

# 价格配置
PRICING_PER_MINUTE=0.15
DEFAULT_SESSION_TIMEOUT=3600
MAX_CONCURRENT_SESSIONS=50

# 支付配置（可选）
STRIPE_PUBLIC_KEY=pk_live_...
STRIPE_SECRET_KEY=sk_live_...

# 邮件配置（可选）
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_USER=your_email@gmail.com
SMTP_PASSWORD=your_email_password
```

### 生成强密码

```bash
# 生成随机密码
openssl rand -base64 32

# 生成 JWT 密钥
openssl rand -hex 32
```

## 🚀 步骤3: SSL 证书配置

### 选项1: Let's Encrypt 免费证书（推荐）

```bash
# 安装 certbot
sudo apt install certbot  # Ubuntu
sudo yum install certbot  # CentOS

# 获取证书
sudo certbot certonly --standalone -d your-domain.com

# 复制证书到项目目录
sudo cp /etc/letsencrypt/live/your-domain.com/fullchain.pem ssl/cert.pem
sudo cp /etc/letsencrypt/live/your-domain.com/privkey.pem ssl/key.pem
sudo chown $USER:$USER ssl/*.pem

# 设置自动续期
echo "0 12 * * * /usr/bin/certbot renew --quiet" | sudo crontab -
```

### 选项2: 使用现有证书

```bash
# 将证书文件复制到 ssl 目录
cp your-cert.pem ssl/cert.pem
cp your-private-key.pem ssl/key.pem
chmod 644 ssl/cert.pem
chmod 600 ssl/key.pem
```

### 选项3: 临时自签名证书（仅用于测试）

```bash
# 项目会自动生成自签名证书
# 生产环境请使用有效的 SSL 证书
```

## 🚀 步骤4: 初始化和启动服务

### 设置脚本权限

```bash
chmod +x deploy.sh
chmod +x monitoring.sh
```

### 初始化项目

```bash
# 执行完整初始化
./deploy.sh init
```

这个命令会：
1. 检查系统要求
2. 验证配置文件
3. 创建必要目录
4. 生成 SSL 证书（如果不存在）
5. 构建 Docker 镜像
6. 初始化数据库
7. 启动所有服务
8. 创建初始备份

### 验证部署

```bash
# 检查服务状态
./deploy.sh status

# 查看服务健康状态
./monitoring.sh check

# 测试 API 接口
curl http://localhost:3000/health
```

## 🚀 步骤5: 首次配置

### 访问 Web 界面

1. 打开浏览器访问 `https://your-domain.com`
2. 如果使用自签名证书，浏览器会显示安全警告，选择「继续访问」

### 管理员登录

- 用户名: `admin`
- 密码: `admin123456`

⚠️ **重要**: 首次登录后请立即修改管理员密码！

### 系统配置验证

1. **测试用户注册**
   - 创建测试用户账户
   - 验证邮箱验证功能（如果启用）

2. **测试会话创建**
   - 为测试用户充值
   - 创建 Claude Code 终端会话
   - 验证终端功能正常

3. **测试计费系统**
   - 验证会话时间计费
   - 检查账单记录

## 🚀 步骤6: 生产环境优化

### 性能调优

```bash
# 编辑 docker-compose.yml 增加资源限制
vim docker-compose.yml

# 示例配置
services:
  api_server:
    deploy:
      resources:
        limits:
          memory: 2G
          cpus: '1.0'
        reservations:
          memory: 1G
          cpus: '0.5'
```

### 数据库优化

```bash
# 连接到 MySQL 容器
docker-compose exec mysql mysql -u root -p

# 执行优化
OPTIMIZE TABLE sessions;
OPTIMIZE TABLE billing_records;
OPTIMIZE TABLE users;

# 检查慢查询
SHOW VARIABLES LIKE 'slow_query_log';
SET GLOBAL slow_query_log = 'ON';
```

### 设置监控和报警

```bash
# 添加定时监控任务
crontab -e

# 添加以下行：
# 每5分钟检查系统健康状态
*/5 * * * * /path/to/claude-ttyd-service/monitoring.sh check

# 每天凌晨2点创建备份
0 2 * * * /path/to/claude-ttyd-service/deploy.sh backup

# 每周日凌晨3点清理旧日志
0 3 * * 0 find /path/to/claude-ttyd-service/logs -name "*.log" -mtime +30 -delete
```

### 配置日志轮转

```bash
# 创建 logrotate 配置
sudo vim /etc/logrotate.d/claude-ttyd

# 添加以下内容：
/path/to/claude-ttyd-service/logs/*.log {
    daily
    missingok
    rotate 30
    compress
    delaycompress
    notifempty
    create 644 root root
    postrotate
        /bin/kill -USR1 $(cat /var/run/nginx.pid 2>/dev/null) 2>/dev/null || true
    endscript
}
```

## 🚀 步骤7: 安全加固

### 系统安全

```bash
# 禁用 root SSH 登录
sudo vim /etc/ssh/sshd_config
# 设置: PermitRootLogin no

# 配置 fail2ban
sudo apt install fail2ban
sudo systemctl enable fail2ban
sudo systemctl start fail2ban

# 定期安全更新
echo "0 2 * * * apt update && apt upgrade -y" | sudo crontab -
```

### 应用安全

```bash
# 更改默认管理员密码
# 通过 Web 界面或数据库直接修改

# 配置强密码策略
# 在用户注册时强制使用强密码

# 定期轮换 JWT 密钥
# 生成新的 JWT_SECRET 并重启服务
```

### 网络安全

```bash
# 配置 Docker 网络隔离
# 已在 docker-compose.yml 中配置

# 限制容器资源
# 防止单个容器占用过多资源

# 配置 Nginx 安全头
# 已在 nginx.conf 中配置
```

## 🚀 步骤8: 备份和恢复

### 自动备份

```bash
# 备份脚本已集成在 deploy.sh 中
./deploy.sh backup

# 查看备份文件
ls -la backups/
```

### 手动备份

```bash
# 备份数据库
docker-compose exec mysql mysqldump -u root -p"$MYSQL_ROOT_PASSWORD" claude_ttyd_db > backup_$(date +%Y%m%d).sql

# 备份配置文件
tar -czf config_backup_$(date +%Y%m%d).tar.gz .env ssl/ nginx/

# 备份日志文件
tar -czf logs_backup_$(date +%Y%m%d).tar.gz logs/
```

### 数据恢复

```bash
# 恢复数据库
docker-compose exec -T mysql mysql -u root -p"$MYSQL_ROOT_PASSWORD" claude_ttyd_db < backup_20231201.sql

# 恢复配置文件
tar -xzf config_backup_20231201.tar.gz
```

## 📊 监控和维护

### 日常监控

```bash
# 检查系统状态
./monitoring.sh check

# 查看资源使用
./monitoring.sh resources

# 查看服务状态
./deploy.sh status

# 查看最新日志
tail -f logs/combined-$(date +%Y-%m-%d).log
```

### 性能监控

```bash
# 生成性能报告
./monitoring.sh report

# 查看容器资源使用
docker stats $(docker-compose ps -q)

# 查看数据库性能
docker-compose exec mysql mysql -u root -p -e "SHOW PROCESSLIST;"
```

### 故障处理

```bash
# 重启服务
./deploy.sh restart

# 查看错误日志
tail -f logs/error-$(date +%Y-%m-%d).log

# 清理过期会话
docker-compose exec api_server node -e "require('./services/cleanup').cleanupExpiredSessions()"
```

## 🔧 常见部署问题

### 问题1: Docker 权限错误

```bash
# 解决方案
sudo usermod -aG docker $USER
newgrp docker
# 或者重新登录
```

### 问题2: 端口被占用

```bash
# 检查端口占用
sudo netstat -tlnp | grep :80
sudo netstat -tlnp | grep :443

# 停止占用进程
sudo kill -9 <PID>
```

### 问题3: SSL 证书问题

```bash
# 检查证书有效期
openssl x509 -in ssl/cert.pem -text -noout | grep "Not After"

# 重新生成证书
sudo certbot renew
```

### 问题4: 数据库连接失败

```bash
# 检查数据库状态
docker-compose logs mysql

# 重置数据库
docker-compose down
docker volume rm claude-ttyd-service_mysql_data
./deploy.sh init
```

## 📈 扩展部署

### 多服务器部署

对于高并发场景，可以考虑：

1. **负载均衡器**
   - 使用 Nginx 或 HAProxy
   - 多个 API 服务器实例

2. **数据库集群**
   - MySQL 主从复制
   - 读写分离

3. **Redis 集群**
   - Redis Sentinel
   - 高可用性配置

### 容器编排

使用 Kubernetes 部署：

```yaml
# 示例 k8s 配置
apiVersion: apps/v1
kind: Deployment
metadata:
  name: claude-ttyd-api
spec:
  replicas: 3
  selector:
    matchLabels:
      app: claude-ttyd-api
  template:
    metadata:
      labels:
        app: claude-ttyd-api
    spec:
      containers:
      - name: api
        image: claude-ttyd-api:latest
        ports:
        - containerPort: 3000
```

## ✅ 部署检查清单

部署完成后，请确认以下项目：

- [ ] 所有 Docker 容器正常运行
- [ ] Web 界面可以正常访问
- [ ] SSL 证书正确配置
- [ ] 用户注册和登录功能正常
- [ ] Claude API 连接正常
- [ ] 会话创建和终端功能正常
- [ ] 计费系统工作正常
- [ ] 数据库备份正常执行
- [ ] 监控脚本正常运行
- [ ] 日志记录正常
- [ ] 安全配置到位
- [ ] 管理员密码已修改

## 🎉 部署完成

恭喜！您已成功部署 Claude Code Terminal Service。

- 🌐 **Web 界面**: https://your-domain.com
- 📊 **管理后台**: https://your-domain.com/admin
- 📱 **API 文档**: https://your-domain.com/api/docs

如需技术支持，请查看 [README.md](README.md) 中的故障排除部分。