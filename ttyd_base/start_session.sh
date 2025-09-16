#!/bin/bash

# 设置Claude API配置
if [ -n "$CLAUDE_API_KEY" ]; then
    echo "设置Claude API配置..."
    mkdir -p ~/.config/claude_code

    # 创建配置文件
    cat > ~/.config/claude_code/config.yaml << EOF
api_key: $CLAUDE_API_KEY
EOF

    # 如果设置了自定义API URL，则添加到配置中
    if [ -n "$ANTHROPIC_BASE_URL" ] && [ "$ANTHROPIC_BASE_URL" != "https://api.anthropic.com" ]; then
        echo "base_url: $ANTHROPIC_BASE_URL" >> ~/.config/claude_code/config.yaml
        echo "使用自定义API端点: $ANTHROPIC_BASE_URL"
    fi
fi

# 设置终端环境
export TERM=xterm-256color
export PS1='\[\033[01;32m\]\u@claude-terminal\[\033[00m\]:\[\033[01;34m\]\w\[\033[00m\]\$ '

# 创建工作目录
mkdir -p ~/workspace
cd ~/workspace

# 启动欢迎信息
cat << 'EOF'
╔══════════════════════════════════════════════════════════════╗
║                    欢迎使用 Claude Code 终端                  ║
║                                                              ║
║  • 您现在可以使用 Claude Code CLI 进行AI辅助编程               ║
║  • 运行 'claude help' 查看可用命令                            ║
║  • 工作目录: ~/workspace                                     ║
║  • 会话将在空闲超时后自动结束                                  ║
║                                                              ║
║  提示: 使用 'claude chat "你的问题"' 开始对话                   ║
╚══════════════════════════════════════════════════════════════╝

EOF

# 启动ttyd
exec ttyd \
    --port 7681 \
    --interface 0.0.0.0 \
    --credential "${TTYD_USERNAME}:${TTYD_PASSWORD}" \
    --index /home/claude_user/terminal.html \
    --title "Claude Code Terminal - Session ${SESSION_ID}" \
    --reconnect 10 \
    --max-clients 1 \
    --once \
    bash