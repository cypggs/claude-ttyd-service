FROM ubuntu:22.04

# 安装基础软件包
RUN apt-get update && apt-get install -y \
    curl \
    wget \
    git \
    vim \
    nano \
    htop \
    build-essential \
    python3 \
    python3-pip \
    nodejs \
    npm \
    ttyd \
    sudo \
    && rm -rf /var/lib/apt/lists/*

# 创建非root用户
RUN useradd -m -s /bin/bash claude_user && \
    echo "claude_user:claude_user" | chpasswd && \
    usermod -aG sudo claude_user && \
    echo "claude_user ALL=(ALL) NOPASSWD:ALL" >> /etc/sudoers

# 安装Claude Code CLI
RUN curl -fsSL https://claude.ai/claude_code_cli.sh | bash

# 设置工作目录
WORKDIR /home/claude_user

# 创建claude配置目录
RUN mkdir -p /home/claude_user/.config/claude_code && \
    chown -R claude_user:claude_user /home/claude_user

# 切换到非root用户
USER claude_user

# 设置环境变量
ENV USER=claude_user
ENV HOME=/home/claude_user
ENV SHELL=/bin/bash

# 复制启动脚本
COPY start_session.sh /home/claude_user/start_session.sh
USER root
RUN chmod +x /home/claude_user/start_session.sh && \
    chown claude_user:claude_user /home/claude_user/start_session.sh
USER claude_user

# 暴露ttyd端口
EXPOSE 7681

# 启动命令
CMD ["/home/claude_user/start_session.sh"]