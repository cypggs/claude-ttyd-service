#!/bin/bash

# Claude TTY Service 部署脚本
# 使用方法: ./deploy.sh [init|start|stop|restart|update|logs|status]

set -e

# 配置变量
PROJECT_NAME="claude-ttyd-service"
COMPOSE_FILE="docker-compose.yml"
ENV_FILE=".env"
BACKUP_DIR="./backups"
LOG_FILE="./logs/deploy.log"

# 颜色输出
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m' # No Color

# 日志函数
log() {
    echo -e "${GREEN}[$(date +'%Y-%m-%d %H:%M:%S')]${NC} $1" | tee -a "$LOG_FILE"
}

warn() {
    echo -e "${YELLOW}[$(date +'%Y-%m-%d %H:%M:%S')] WARNING:${NC} $1" | tee -a "$LOG_FILE"
}

error() {
    echo -e "${RED}[$(date +'%Y-%m-%d %H:%M:%S')] ERROR:${NC} $1" | tee -a "$LOG_FILE"
    exit 1
}

info() {
    echo -e "${BLUE}[$(date +'%Y-%m-%d %H:%M:%S')] INFO:${NC} $1" | tee -a "$LOG_FILE"
}

# 检查必要的工具
check_requirements() {
    log "检查系统要求..."

    # 检查 Docker
    if ! command -v docker &> /dev/null; then
        error "Docker 未安装。请先安装 Docker。"
    fi

    # 检查 Docker Compose
    if ! command -v docker-compose &> /dev/null; then
        error "Docker Compose 未安装。请先安装 Docker Compose。"
    fi

    # 检查 Docker 服务状态
    if ! docker info &> /dev/null; then
        error "Docker 服务未运行。请启动 Docker 服务。"
    fi

    # 检查用户权限
    if ! docker ps &> /dev/null; then
        error "当前用户无权限访问 Docker。请将用户添加到 docker 组或使用 sudo。"
    fi

    log "系统要求检查完成 ✓"
}

# 检查配置文件
check_config() {
    log "检查配置文件..."

    if [ ! -f "$ENV_FILE" ]; then
        warn "环境配置文件 $ENV_FILE 不存在。"
        if [ -f "$ENV_FILE.example" ]; then
            info "复制示例配置文件..."
            cp "$ENV_FILE.example" "$ENV_FILE"
            warn "请编辑 $ENV_FILE 文件并设置正确的配置值。"
            info "必要的配置项包括:"
            echo "  - MYSQL_ROOT_PASSWORD"
            echo "  - MYSQL_PASSWORD"
            echo "  - REDIS_PASSWORD"
            echo "  - JWT_SECRET"
            echo "  - CLAUDE_API_KEY"
            echo "  - DOMAIN"
            exit 1
        else
            error "未找到环境配置文件模板。"
        fi
    fi

    # 检查必要的环境变量
    source "$ENV_FILE"

    if [ -z "$MYSQL_ROOT_PASSWORD" ]; then
        error "MYSQL_ROOT_PASSWORD 未设置"
    fi

    if [ -z "$MYSQL_PASSWORD" ]; then
        error "MYSQL_PASSWORD 未设置"
    fi

    if [ -z "$JWT_SECRET" ]; then
        error "JWT_SECRET 未设置"
    fi

    if [ -z "$CLAUDE_API_KEY" ]; then
        warn "CLAUDE_API_KEY 未设置，用户需要自行配置"
    fi

    if [ -z "$DOMAIN" ]; then
        warn "DOMAIN 未设置，将使用 localhost"
    fi

    log "配置文件检查完成 ✓"
}

# 创建必要的目录
create_directories() {
    log "创建必要目录..."

    mkdir -p logs
    mkdir -p "$BACKUP_DIR"
    mkdir -p ssl
    mkdir -p nginx/conf.d

    # 设置权限
    chmod 755 logs
    chmod 755 "$BACKUP_DIR"
    chmod 755 ssl

    log "目录创建完成 ✓"
}

# 生成SSL证书（自签名，用于开发/测试）
generate_ssl_certs() {
    log "检查SSL证书..."

    if [ ! -f "ssl/cert.pem" ] || [ ! -f "ssl/key.pem" ]; then
        warn "SSL证书不存在，生成自签名证书（仅用于开发/测试）"

        openssl req -x509 -newkey rsa:4096 -keyout ssl/key.pem -out ssl/cert.pem -days 365 -nodes \
            -subj "/C=US/ST=State/L=City/O=Organization/CN=${DOMAIN:-localhost}" || error "SSL证书生成失败"

        chmod 600 ssl/key.pem
        chmod 644 ssl/cert.pem

        warn "生产环境请使用有效的SSL证书（如 Let's Encrypt）"
    fi

    log "SSL证书检查完成 ✓"
}

# 构建Docker镜像
build_images() {
    log "构建Docker镜像..."

    # 构建ttyd基础镜像
    log "构建ttyd基础镜像..."
    docker-compose build ttyd_base_builder || error "ttyd基础镜像构建失败"

    # 构建API服务器镜像
    log "构建API服务器镜像..."
    docker-compose build api_server || error "API服务器镜像构建失败"

    log "镜像构建完成 ✓"
}

# 初始化数据库
init_database() {
    log "初始化数据库..."

    # 启动MySQL服务
    docker-compose up -d mysql

    # 等待MySQL启动
    log "等待MySQL启动..."
    for i in {1..30}; do
        if docker-compose exec mysql mysql -u root -p"$MYSQL_ROOT_PASSWORD" -e "SELECT 1" &> /dev/null; then
            break
        fi
        sleep 2
        if [ $i -eq 30 ]; then
            error "MySQL启动超时"
        fi
    done

    log "数据库初始化完成 ✓"
}

# 启动服务
start_services() {
    log "启动服务..."

    # 启动所有服务
    docker-compose up -d

    # 等待服务启动
    log "等待服务启动..."
    sleep 10

    # 检查服务状态
    check_services_health

    log "服务启动完成 ✓"
}

# 检查服务健康状态
check_services_health() {
    log "检查服务健康状态..."

    local all_healthy=true

    # 检查MySQL
    if docker-compose exec mysql mysql -u root -p"$MYSQL_ROOT_PASSWORD" -e "SELECT 1" &> /dev/null; then
        info "MySQL: 健康 ✓"
    else
        error "MySQL: 不健康 ✗"
        all_healthy=false
    fi

    # 检查Redis
    if docker-compose exec redis redis-cli -a "$REDIS_PASSWORD" ping | grep -q "PONG"; then
        info "Redis: 健康 ✓"
    else
        error "Redis: 不健康 ✗"
        all_healthy=false
    fi

    # 检查API服务器
    sleep 5
    if curl -s http://localhost:3000/health | grep -q "ok"; then
        info "API服务器: 健康 ✓"
    else
        warn "API服务器: 可能还在启动中..."
    fi

    # 检查Nginx
    if curl -s -o /dev/null -w "%{http_code}" http://localhost | grep -q "200\|301\|302"; then
        info "Nginx: 健康 ✓"
    else
        warn "Nginx: 可能还在启动中..."
    fi

    if [ "$all_healthy" = true ]; then
        log "所有核心服务健康 ✓"
    else
        warn "部分服务不健康，请检查日志"
    fi
}

# 停止服务
stop_services() {
    log "停止服务..."
    docker-compose down
    log "服务停止完成 ✓"
}

# 重启服务
restart_services() {
    log "重启服务..."
    stop_services
    start_services
    log "服务重启完成 ✓"
}

# 更新服务
update_services() {
    log "更新服务..."

    # 创建备份
    create_backup

    # 拉取最新代码（如果使用Git）
    if [ -d ".git" ]; then
        log "拉取最新代码..."
        git pull || warn "代码拉取失败，请手动更新"
    fi

    # 重新构建镜像
    build_images

    # 重启服务
    restart_services

    log "服务更新完成 ✓"
}

# 创建备份
create_backup() {
    log "创建备份..."

    local backup_date=$(date +%Y%m%d_%H%M%S)
    local backup_file="$BACKUP_DIR/backup_$backup_date.sql"

    # 备份数据库
    docker-compose exec mysql mysqldump -u root -p"$MYSQL_ROOT_PASSWORD" claude_ttyd_db > "$backup_file" 2>/dev/null || error "数据库备份失败"

    # 压缩备份文件
    gzip "$backup_file"

    # 删除7天前的备份
    find "$BACKUP_DIR" -name "backup_*.sql.gz" -mtime +7 -delete

    log "备份完成: $backup_file.gz ✓"
}

# 查看日志
view_logs() {
    local service=$1
    if [ -z "$service" ]; then
        docker-compose logs -f
    else
        docker-compose logs -f "$service"
    fi
}

# 显示服务状态
show_status() {
    echo
    echo "=== Claude TTY Service 状态 ==="
    echo

    docker-compose ps

    echo
    echo "=== 服务访问地址 ==="
    echo "Web界面: https://${DOMAIN:-localhost}"
    echo "API接口: https://${DOMAIN:-localhost}/api"
    echo "健康检查: http://localhost:3000/health"
    echo

    echo "=== 资源使用情况 ==="
    docker stats --no-stream $(docker-compose ps -q) 2>/dev/null || echo "无法获取统计信息"
}

# 显示帮助信息
show_help() {
    echo "Claude TTY Service 部署脚本"
    echo
    echo "使用方法:"
    echo "  $0 [command]"
    echo
    echo "命令:"
    echo "  init      初始化项目（首次部署时使用）"
    echo "  start     启动所有服务"
    echo "  stop      停止所有服务"
    echo "  restart   重启所有服务"
    echo "  update    更新服务（拉取代码、重新构建、重启）"
    echo "  logs      查看日志 [service_name]"
    echo "  status    显示服务状态"
    echo "  backup    创建数据库备份"
    echo "  help      显示此帮助信息"
    echo
    echo "示例:"
    echo "  $0 init              # 初始化项目"
    echo "  $0 start             # 启动服务"
    echo "  $0 logs api_server   # 查看API服务器日志"
    echo "  $0 backup            # 创建备份"
}

# 主函数
main() {
    local command=${1:-help}

    # 创建日志目录
    mkdir -p "$(dirname "$LOG_FILE")"

    case $command in
        "init")
            log "开始初始化Claude TTY Service..."
            check_requirements
            check_config
            create_directories
            generate_ssl_certs
            build_images
            init_database
            start_services
            create_backup
            show_status
            log "初始化完成！"
            echo
            echo "🎉 Claude TTY Service 已成功部署！"
            echo "📱 Web界面: https://${DOMAIN:-localhost}"
            echo "🔑 默认管理员账户: admin / admin123456"
            echo "📚 请查看用户手册了解更多信息"
            ;;
        "start")
            check_requirements
            start_services
            show_status
            ;;
        "stop")
            stop_services
            ;;
        "restart")
            restart_services
            show_status
            ;;
        "update")
            check_requirements
            update_services
            show_status
            ;;
        "logs")
            view_logs $2
            ;;
        "status")
            show_status
            ;;
        "backup")
            create_backup
            ;;
        "help"|"--help"|"-h")
            show_help
            ;;
        *)
            error "未知命令: $command"
            show_help
            ;;
    esac
}

# 捕获中断信号
trap 'echo; error "脚本被中断"' INT TERM

# 运行主函数
main "$@"