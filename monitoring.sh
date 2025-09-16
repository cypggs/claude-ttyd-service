#!/bin/bash

# Claude TTY Service 监控脚本
# 用于监控服务健康状态、性能指标和资源使用情况

set -e

# 配置变量
PROJECT_NAME="claude-ttyd-service"
LOG_FILE="./logs/monitoring.log"
ALERT_EMAIL=""  # 设置报警邮箱
ALERT_WEBHOOK=""  # 设置报警Webhook URL

# 阈值配置
CPU_THRESHOLD=80        # CPU使用率阈值（百分比）
MEMORY_THRESHOLD=80     # 内存使用率阈值（百分比）
DISK_THRESHOLD=85       # 磁盘使用率阈值（百分比）
RESPONSE_TIME_THRESHOLD=5000  # 响应时间阈值（毫秒）

# 颜色输出
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m'

# 日志函数
log() {
    echo -e "${GREEN}[$(date +'%Y-%m-%d %H:%M:%S')]${NC} $1" | tee -a "$LOG_FILE"
}

warn() {
    echo -e "${YELLOW}[$(date +'%Y-%m-%d %H:%M:%S')] WARNING:${NC} $1" | tee -a "$LOG_FILE"
}

error() {
    echo -e "${RED}[$(date +'%Y-%m-%d %H:%M:%S')] ERROR:${NC} $1" | tee -a "$LOG_FILE"
}

info() {
    echo -e "${BLUE}[$(date +'%Y-%m-%d %H:%M:%S')] INFO:${NC} $1" | tee -a "$LOG_FILE"
}

# 发送报警
send_alert() {
    local title="$1"
    local message="$2"
    local severity="$3"  # info, warning, error

    local timestamp=$(date +'%Y-%m-%d %H:%M:%S')
    local full_message="[$timestamp] $title\n\n$message"

    # 发送邮件报警（如果配置了邮箱）
    if [ -n "$ALERT_EMAIL" ] && command -v mail &> /dev/null; then
        echo -e "$full_message" | mail -s "[$severity] Claude TTY Service Alert: $title" "$ALERT_EMAIL"
    fi

    # 发送Webhook报警（如果配置了URL）
    if [ -n "$ALERT_WEBHOOK" ] && command -v curl &> /dev/null; then
        curl -X POST "$ALERT_WEBHOOK" \
            -H "Content-Type: application/json" \
            -d "{\"title\":\"$title\",\"message\":\"$message\",\"severity\":\"$severity\",\"timestamp\":\"$timestamp\"}" \
            &> /dev/null || true
    fi

    # 记录到日志
    case $severity in
        "error")
            error "ALERT: $title - $message"
            ;;
        "warning")
            warn "ALERT: $title - $message"
            ;;
        *)
            info "ALERT: $title - $message"
            ;;
    esac
}

# 检查Docker服务状态
check_docker_services() {
    local all_healthy=true
    local unhealthy_services=""

    info "检查Docker服务状态..."

    # 获取所有服务状态
    local services=$(docker-compose ps --services 2>/dev/null || echo "")

    if [ -z "$services" ]; then
        send_alert "Docker服务检查失败" "无法获取Docker Compose服务列表" "error"
        return 1
    fi

    for service in $services; do
        local status=$(docker-compose ps -q "$service" | xargs docker inspect --format='{{.State.Status}}' 2>/dev/null || echo "unknown")

        if [ "$status" != "running" ]; then
            unhealthy_services="$unhealthy_services $service($status)"
            all_healthy=false
        fi
    done

    if [ "$all_healthy" = false ]; then
        send_alert "Docker服务异常" "以下服务状态异常: $unhealthy_services" "error"
        return 1
    else
        info "Docker服务状态正常 ✓"
        return 0
    fi
}

# 检查API健康状态
check_api_health() {
    info "检查API健康状态..."

    local response_time
    local http_code
    local start_time=$(date +%s%N)

    # 检查健康检查接口
    http_code=$(curl -s -o /dev/null -w "%{http_code}" --max-time 10 "http://localhost:3000/health" 2>/dev/null || echo "000")
    local end_time=$(date +%s%N)

    response_time=$(( (end_time - start_time) / 1000000 ))  # 转换为毫秒

    if [ "$http_code" != "200" ]; then
        send_alert "API健康检查失败" "HTTP响应码: $http_code，响应时间: ${response_time}ms" "error"
        return 1
    fi

    if [ "$response_time" -gt "$RESPONSE_TIME_THRESHOLD" ]; then
        send_alert "API响应时间过长" "响应时间: ${response_time}ms，阈值: ${RESPONSE_TIME_THRESHOLD}ms" "warning"
    fi

    info "API健康状态正常 ✓ (响应时间: ${response_time}ms)"
    return 0
}

# 检查数据库连接
check_database() {
    info "检查数据库连接..."

    # 从环境文件读取数据库密码
    local mysql_password
    if [ -f ".env" ]; then
        source .env
        mysql_password="$MYSQL_ROOT_PASSWORD"
    fi

    if [ -z "$mysql_password" ]; then
        send_alert "数据库检查失败" "无法获取数据库密码" "error"
        return 1
    fi

    # 测试数据库连接
    if docker-compose exec -T mysql mysql -u root -p"$mysql_password" -e "SELECT 1" &> /dev/null; then
        info "数据库连接正常 ✓"
        return 0
    else
        send_alert "数据库连接失败" "无法连接到MySQL数据库" "error"
        return 1
    fi
}

# 检查Redis连接
check_redis() {
    info "检查Redis连接..."

    # 从环境文件读取Redis密码
    local redis_password
    if [ -f ".env" ]; then
        source .env
        redis_password="$REDIS_PASSWORD"
    fi

    if [ -z "$redis_password" ]; then
        send_alert "Redis检查失败" "无法获取Redis密码" "error"
        return 1
    fi

    # 测试Redis连接
    if docker-compose exec -T redis redis-cli -a "$redis_password" ping | grep -q "PONG"; then
        info "Redis连接正常 ✓"
        return 0
    else
        send_alert "Redis连接失败" "无法连接到Redis服务" "error"
        return 1
    fi
}

# 检查系统资源使用率
check_system_resources() {
    info "检查系统资源使用率..."

    # 检查CPU使用率
    local cpu_usage=$(top -bn1 | grep "Cpu(s)" | awk '{print $2}' | awk -F'%' '{print $1}' 2>/dev/null || echo "0")
    cpu_usage=${cpu_usage%.*}  # 去掉小数部分

    if [ "$cpu_usage" -gt "$CPU_THRESHOLD" ]; then
        send_alert "CPU使用率过高" "当前CPU使用率: ${cpu_usage}%，阈值: ${CPU_THRESHOLD}%" "warning"
    fi

    # 检查内存使用率
    local memory_info=$(free | grep Mem)
    local total_mem=$(echo $memory_info | awk '{print $2}')
    local used_mem=$(echo $memory_info | awk '{print $3}')
    local memory_usage=$(( used_mem * 100 / total_mem ))

    if [ "$memory_usage" -gt "$MEMORY_THRESHOLD" ]; then
        send_alert "内存使用率过高" "当前内存使用率: ${memory_usage}%，阈值: ${MEMORY_THRESHOLD}%" "warning"
    fi

    # 检查磁盘使用率
    local disk_usage=$(df -h / | awk 'NR==2 {print $5}' | sed 's/%//')

    if [ "$disk_usage" -gt "$DISK_THRESHOLD" ]; then
        send_alert "磁盘使用率过高" "当前磁盘使用率: ${disk_usage}%，阈值: ${DISK_THRESHOLD}%" "warning"
    fi

    info "系统资源检查完成 - CPU: ${cpu_usage}%, 内存: ${memory_usage}%, 磁盘: ${disk_usage}%"
}

# 检查Docker容器资源使用
check_container_resources() {
    info "检查容器资源使用情况..."

    # 获取容器统计信息
    local stats_output=$(docker stats --no-stream --format "table {{.Name}}\t{{.CPUPerc}}\t{{.MemUsage}}\t{{.MemPerc}}" $(docker-compose ps -q) 2>/dev/null || echo "")

    if [ -z "$stats_output" ]; then
        warn "无法获取容器统计信息"
        return 1
    fi

    # 检查每个容器的资源使用
    echo "$stats_output" | tail -n +2 | while read line; do
        local name=$(echo "$line" | awk '{print $1}')
        local cpu_perc=$(echo "$line" | awk '{print $2}' | sed 's/%//')
        local mem_perc=$(echo "$line" | awk '{print $4}' | sed 's/%//')

        # 检查CPU使用率
        if (( $(echo "$cpu_perc > $CPU_THRESHOLD" | bc -l) )); then
            send_alert "容器CPU使用率过高" "容器 $name CPU使用率: ${cpu_perc}%" "warning"
        fi

        # 检查内存使用率
        if (( $(echo "$mem_perc > $MEMORY_THRESHOLD" | bc -l) )); then
            send_alert "容器内存使用率过高" "容器 $name 内存使用率: ${mem_perc}%" "warning"
        fi
    done

    info "容器资源检查完成 ✓"
}

# 检查活跃会话数量
check_active_sessions() {
    info "检查活跃会话数量..."

    # 从环境文件读取最大会话数
    local max_sessions=50
    if [ -f ".env" ]; then
        source .env
        max_sessions="${MAX_CONCURRENT_SESSIONS:-50}"
    fi

    # 获取当前活跃会话数（通过API）
    local active_sessions
    active_sessions=$(curl -s "http://localhost:3000/api/admin/stats" 2>/dev/null | grep -o '"active_sessions":[0-9]*' | grep -o '[0-9]*' || echo "0")

    if [ "$active_sessions" -gt $(( max_sessions * 90 / 100 )) ]; then
        send_alert "活跃会话数接近上限" "当前活跃会话: $active_sessions，最大会话数: $max_sessions" "warning"
    fi

    info "活跃会话检查完成 - 当前: $active_sessions，最大: $max_sessions"
}

# 检查日志错误
check_log_errors() {
    info "检查最近的错误日志..."

    # 检查最近1小时的错误日志
    local error_count=0
    local log_files=("./logs/combined-$(date +%Y-%m-%d).log" "./logs/error-$(date +%Y-%m-%d).log")

    for log_file in "${log_files[@]}"; do
        if [ -f "$log_file" ]; then
            # 统计最近1小时的错误数量
            local recent_errors=$(grep "$(date -d '1 hour ago' '+%Y-%m-%d %H'):" "$log_file" 2>/dev/null | grep -i "error" | wc -l || echo "0")
            error_count=$((error_count + recent_errors))
        fi
    done

    if [ "$error_count" -gt 10 ]; then
        send_alert "错误日志过多" "最近1小时发现 $error_count 条错误日志" "warning"
    fi

    info "错误日志检查完成 - 最近1小时错误数: $error_count"
}

# 生成监控报告
generate_report() {
    local report_file="./logs/monitoring_report_$(date +%Y%m%d_%H%M%S).txt"

    {
        echo "========================================"
        echo "Claude TTY Service 监控报告"
        echo "生成时间: $(date)"
        echo "========================================"
        echo

        echo "=== 服务状态 ==="
        docker-compose ps
        echo

        echo "=== 系统资源 ==="
        echo "CPU使用率: $(top -bn1 | grep "Cpu(s)" | awk '{print $2}' || echo "未知")"
        echo "内存使用率: $(free | grep Mem | awk '{printf "%.1f%%", $3/$2 * 100.0}')"
        echo "磁盘使用率: $(df -h / | awk 'NR==2 {print $5}')"
        echo

        echo "=== 容器资源 ==="
        docker stats --no-stream $(docker-compose ps -q) 2>/dev/null || echo "无法获取容器统计信息"
        echo

        echo "=== 网络连接 ==="
        netstat -tlnp | grep -E ":80|:443|:3000|:3306|:6379" || echo "无法获取网络连接信息"
        echo

        echo "=== 最近日志 ==="
        echo "最近10条应用日志:"
        tail -n 10 "./logs/combined-$(date +%Y-%m-%d).log" 2>/dev/null || echo "无日志文件"
        echo

    } > "$report_file"

    info "监控报告已生成: $report_file"
}

# 完整健康检查
full_health_check() {
    log "开始完整健康检查..."

    local overall_status=0

    # 检查Docker服务
    check_docker_services || overall_status=1

    # 检查API健康状态
    check_api_health || overall_status=1

    # 检查数据库
    check_database || overall_status=1

    # 检查Redis
    check_redis || overall_status=1

    # 检查系统资源
    check_system_resources

    # 检查容器资源
    check_container_resources

    # 检查活跃会话
    check_active_sessions

    # 检查错误日志
    check_log_errors

    if [ $overall_status -eq 0 ]; then
        log "健康检查完成 - 系统状态正常 ✓"
    else
        error "健康检查完成 - 发现问题，请查看日志"
    fi

    return $overall_status
}

# 显示帮助信息
show_help() {
    echo "Claude TTY Service 监控脚本"
    echo
    echo "使用方法:"
    echo "  $0 [command]"
    echo
    echo "命令:"
    echo "  check         执行完整健康检查"
    echo "  services      检查Docker服务状态"
    echo "  api           检查API健康状态"
    echo "  database      检查数据库连接"
    echo "  redis         检查Redis连接"
    echo "  resources     检查系统资源使用率"
    echo "  containers    检查容器资源使用"
    echo "  sessions      检查活跃会话数量"
    echo "  logs          检查错误日志"
    echo "  report        生成监控报告"
    echo "  help          显示此帮助信息"
    echo
    echo "环境变量配置:"
    echo "  ALERT_EMAIL      报警邮箱地址"
    echo "  ALERT_WEBHOOK    报警Webhook URL"
    echo
    echo "示例:"
    echo "  $0 check                    # 完整健康检查"
    echo "  $0 resources                # 仅检查系统资源"
    echo "  ALERT_EMAIL=admin@example.com $0 check  # 设置报警邮箱"
}

# 主函数
main() {
    local command=${1:-check}

    # 创建日志目录
    mkdir -p "$(dirname "$LOG_FILE")"

    # 读取环境变量
    ALERT_EMAIL=${ALERT_EMAIL:-""}
    ALERT_WEBHOOK=${ALERT_WEBHOOK:-""}

    case $command in
        "check")
            full_health_check
            ;;
        "services")
            check_docker_services
            ;;
        "api")
            check_api_health
            ;;
        "database")
            check_database
            ;;
        "redis")
            check_redis
            ;;
        "resources")
            check_system_resources
            ;;
        "containers")
            check_container_resources
            ;;
        "sessions")
            check_active_sessions
            ;;
        "logs")
            check_log_errors
            ;;
        "report")
            generate_report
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

# 运行主函数
main "$@"