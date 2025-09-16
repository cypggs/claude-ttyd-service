# Claude API 端点自定义功能

## 🌐 功能概述

Claude TTY Service 现在支持自定义 Claude API 端点，允许用户：

1. **使用官方 API** - https://api.anthropic.com（默认）
2. **使用第三方代理** - 如 https://api5.ai
3. **配置自定义端点** - 任何兼容的 API 服务

## 🔧 配置方式

### 1. 系统级配置

在 `.env` 文件中设置默认端点：

```bash
# Claude API配置
CLAUDE_API_KEY=your_claude_api_key_here
ANTHROPIC_BASE_URL=https://api.anthropic.com

# 使用第三方代理示例
# ANTHROPIC_BASE_URL=https://api5.ai

# 使用自定义端点示例
# ANTHROPIC_BASE_URL=https://your-custom-api.com
```

### 2. 用户级配置

用户可以在以下位置自定义API端点：

#### 注册时配置
- 在用户注册页面选择或输入API端点
- 支持预设选项和自定义URL

#### 设置页面配置
- 登录后在「账户设置」中修改API端点
- 实时生效，无需重启服务

## 📋 支持的API端点

### 官方端点
- **Anthropic官方**: https://api.anthropic.com
- 稳定性最高，功能最全

### 第三方代理
- **api5.ai**: https://api5.ai
- **其他代理服务**: 根据需要配置

### 自定义端点
- 企业内部API网关
- 自建代理服务
- 其他兼容服务

## 🔒 安全考虑

1. **API密钥保护**
   - 所有API密钥均加密存储
   - 容器间隔离传输

2. **端点验证**
   - URL格式验证
   - HTTPS强制要求

3. **访问控制**
   - 每用户独立配置
   - 不影响其他用户

## 🎯 使用场景

### 企业部署
```bash
# 企业内部API网关
ANTHROPIC_BASE_URL=https://api-gateway.company.com/claude

# 或在用户设置中个别配置
```

### 地区优化
```bash
# 使用地区优化的代理
ANTHROPIC_BASE_URL=https://asia.claude-proxy.com

# 提高访问速度和稳定性
```

### 成本控制
```bash
# 使用成本更低的代理服务
ANTHROPIC_BASE_URL=https://budget.claude-api.com

# 降低API调用成本
```

## 🛠️ 技术实现

### 数据库字段
```sql
-- 用户表新增字段
ALTER TABLE users ADD COLUMN anthropic_base_url VARCHAR(255) NULL DEFAULT 'https://api.anthropic.com';
```

### 环境变量传递
```javascript
// 容器环境变量
Env: [
    `CLAUDE_API_KEY=${userApiKey}`,
    `ANTHROPIC_BASE_URL=${userBaseUrl || defaultBaseUrl}`,
    // ...其他变量
]
```

### Claude Code配置
```yaml
# ~/.config/claude_code/config.yaml
api_key: your_api_key_here
base_url: https://custom-api.com  # 自定义端点
```

## 🔧 故障排除

### 常见问题

**1. API端点无法访问**
```bash
# 检查网络连接
curl -I https://your-custom-api.com

# 检查容器内网络
docker exec -it container_name curl -I https://your-custom-api.com
```

**2. 认证失败**
- 确认API密钥有效
- 检查端点是否支持相同的认证方式
- 验证API格式兼容性

**3. 功能限制**
- 某些第三方端点可能不支持全部功能
- 检查API版本兼容性
- 测试核心功能可用性

### 调试步骤

1. **检查配置**
```bash
# 查看用户配置
SELECT username, anthropic_base_url FROM users WHERE id = ?;

# 检查环境变量
docker exec container_name env | grep ANTHROPIC
```

2. **测试连接**
```bash
# 在容器内测试API连接
docker exec -it container_name claude --help
```

3. **查看日志**
```bash
# 查看会话创建日志
tail -f logs/combined-$(date +%Y-%m-%d).log | grep "API"
```

## 📈 性能优化

### 端点选择建议

1. **延迟优化**
   - 选择地理位置最近的端点
   - 使用CDN加速的代理服务

2. **稳定性优化**
   - 配置备用端点
   - 监控端点可用性

3. **成本优化**
   - 比较不同端点的价格
   - 考虑批量请求折扣

### 监控指标

```bash
# 端点响应时间
./monitoring.sh api

# 错误率统计
grep "API_ERROR" logs/error-$(date +%Y-%m-%d).log | wc -l

# 端点使用分布
SELECT anthropic_base_url, COUNT(*) FROM sessions
WHERE start_time >= DATE_SUB(NOW(), INTERVAL 1 DAY)
GROUP BY anthropic_base_url;
```

## 🎯 最佳实践

1. **默认配置**
   - 系统级使用稳定的官方端点
   - 为新用户设置合理默认值

2. **用户教育**
   - 提供端点选择指南
   - 说明各端点的特点和限制

3. **监控告警**
   - 监控端点可用性
   - 及时处理API错误

4. **备份方案**
   - 配置多个备用端点
   - 自动故障切换机制

## 🔮 未来扩展

### 计划功能
- [ ] 端点健康检查
- [ ] 自动故障切换
- [ ] 负载均衡支持
- [ ] 端点性能统计
- [ ] 批量端点管理

### API兼容性
- 支持OpenAI格式API
- 支持其他AI服务商
- 插件化端点管理

---

通过自定义API端点功能，Claude TTY Service 现在可以灵活适应各种部署环境和使用需求，为用户提供更好的服务体验。