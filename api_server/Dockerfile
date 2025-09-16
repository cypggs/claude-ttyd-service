FROM node:18-alpine

# 安装Docker CLI (用于管理ttyd容器)
RUN apk add --no-cache docker-cli

# 创建应用目录
WORKDIR /app

# 复制package文件
COPY package*.json ./

# 安装依赖
RUN npm ci --only=production

# 复制应用代码
COPY . .

# 创建日志目录
RUN mkdir -p logs

# 暴露端口
EXPOSE 3000

# 启动应用
CMD ["node", "server.js"]