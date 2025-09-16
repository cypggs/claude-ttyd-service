// 主应用类
class ClaudeTTYApp {
    constructor() {
        this.currentUser = null;
        this.currentTab = 'dashboard';
        this.init();
    }

    // 初始化应用
    async init() {
        this.setupEventListeners();
        await this.checkAuth();
        this.setupPeriodicUpdates();
    }

    // 设置事件监听器
    setupEventListeners() {
        // 认证相关
        document.getElementById('loginForm').addEventListener('submit', (e) => this.handleLogin(e));
        document.getElementById('registerForm').addEventListener('submit', (e) => this.handleRegister(e));
        document.getElementById('logoutBtn').addEventListener('click', () => this.handleLogout());

        // 显示切换
        document.getElementById('showRegisterBtn').addEventListener('click', (e) => {
            e.preventDefault();
            this.showRegister();
        });
        document.getElementById('showLoginBtn').addEventListener('click', (e) => {
            e.preventDefault();
            this.showLogin();
        });

        // 导航
        document.getElementById('dashboardTab').addEventListener('click', (e) => {
            e.preventDefault();
            this.showTab('dashboard');
        });
        document.getElementById('sessionsTab').addEventListener('click', (e) => {
            e.preventDefault();
            this.showTab('sessions');
        });
        document.getElementById('billingTab').addEventListener('click', (e) => {
            e.preventDefault();
            this.showTab('billing');
        });
        document.getElementById('settingsTab').addEventListener('click', (e) => {
            e.preventDefault();
            this.showTab('settings');
        });

        // 快速操作
        document.getElementById('createSessionBtn').addEventListener('click', () => this.showCreateSessionModal());
        document.getElementById('topupBtn').addEventListener('click', () => this.showTopupModal());
        document.getElementById('viewSessionsBtn').addEventListener('click', () => this.showTab('sessions'));

        // 模态框操作
        document.getElementById('confirmCreateSession').addEventListener('click', () => this.createSession());
        document.getElementById('confirmTopup').addEventListener('click', () => this.performTopup());

        // 设置表单
        document.getElementById('settingsForm').addEventListener('submit', (e) => this.handleSettingsUpdate(e));

        // API端点选择处理
        document.getElementById('anthropicBaseUrl').addEventListener('change', (e) => this.handleBaseUrlChange(e, 'customBaseUrl'));
        document.getElementById('settingsBaseUrl').addEventListener('change', (e) => this.handleBaseUrlChange(e, 'settingsCustomBaseUrl'));
    }

    // 检查认证状态
    async checkAuth() {
        try {
            if (api.token) {
                const userData = await api.verifyToken();
                this.currentUser = userData.user;
                this.showMainApp();
                await this.loadDashboardData();
            } else {
                this.showLogin();
            }
        } catch (error) {
            console.error('认证检查失败:', error);
            this.showLogin();
        }
    }

    // 处理登录
    async handleLogin(e) {
        e.preventDefault();
        const username = document.getElementById('loginUsername').value;
        const password = document.getElementById('loginPassword').value;

        try {
            this.showLoading('loginForm');
            const response = await api.login({ username, password });
            this.currentUser = response.user;
            this.showNotification('登录成功！', 'success');
            this.showMainApp();
            await this.loadDashboardData();
        } catch (error) {
            this.showNotification(error.message, 'error');
        } finally {
            this.hideLoading('loginForm');
        }
    }

    // 处理注册
    async handleRegister(e) {
        e.preventDefault();
        const username = document.getElementById('registerUsername').value;
        const email = document.getElementById('registerEmail').value;
        const password = document.getElementById('registerPassword').value;
        const confirmPassword = document.getElementById('confirmPassword').value;
        const claudeApiKey = document.getElementById('claudeApiKey').value;
        const anthropicBaseUrl = this.getSelectedBaseUrl('anthropicBaseUrl', 'customBaseUrl');

        if (password !== confirmPassword) {
            this.showNotification('密码确认不一致', 'error');
            return;
        }

        try {
            this.showLoading('registerForm');
            await api.register({
                username,
                email,
                password,
                claude_api_key: claudeApiKey || undefined,
                anthropic_base_url: anthropicBaseUrl || undefined
            });
            this.showNotification('注册成功！请登录', 'success');
            this.showLogin();
        } catch (error) {
            this.showNotification(error.message, 'error');
        } finally {
            this.hideLoading('registerForm');
        }
    }

    // 处理登出
    async handleLogout() {
        try {
            await api.logout();
            this.currentUser = null;
            this.showNotification('已退出登录', 'info');
            this.showLogin();
        } catch (error) {
            console.error('登出失败:', error);
        }
    }

    // 显示界面
    showLogin() {
        document.getElementById('loginSection').style.display = 'block';
        document.getElementById('registerSection').style.display = 'none';
        document.getElementById('mainApp').style.display = 'none';
        document.getElementById('authButtons').style.display = 'block';
        document.getElementById('userMenu').style.display = 'none';
    }

    showRegister() {
        document.getElementById('loginSection').style.display = 'none';
        document.getElementById('registerSection').style.display = 'block';
        document.getElementById('mainApp').style.display = 'none';
    }

    showMainApp() {
        document.getElementById('loginSection').style.display = 'none';
        document.getElementById('registerSection').style.display = 'none';
        document.getElementById('mainApp').style.display = 'block';
        document.getElementById('authButtons').style.display = 'none';
        document.getElementById('userMenu').style.display = 'block';
        document.getElementById('usernameDisplay').textContent = this.currentUser.username;
    }

    // 显示标签页
    showTab(tabName) {
        // 隐藏所有标签页内容
        document.querySelectorAll('.tab-content').forEach(tab => {
            tab.style.display = 'none';
        });

        // 移除所有活跃状态
        document.querySelectorAll('.nav-link').forEach(link => {
            link.classList.remove('active');
        });

        // 显示目标标签页
        document.getElementById(`${tabName}Content`).style.display = 'block';
        document.getElementById(`${tabName}Tab`).classList.add('active');

        this.currentTab = tabName;

        // 加载标签页数据
        this.loadTabData(tabName);
    }

    // 加载标签页数据
    async loadTabData(tabName) {
        switch (tabName) {
            case 'dashboard':
                await this.loadDashboardData();
                break;
            case 'sessions':
                await this.loadSessionsData();
                break;
            case 'billing':
                await this.loadBillingData();
                break;
            case 'settings':
                await this.loadSettingsData();
                break;
        }
    }

    // 加载仪表板数据
    async loadDashboardData() {
        try {
            const [balance, sessions, stats] = await Promise.all([
                api.getBalance(),
                api.getSessionsList(),
                api.getUsageStatistics('month')
            ]);

            // 更新余额显示
            document.getElementById('balanceDisplay').textContent = `$${balance.balance.toFixed(2)}`;

            // 更新活跃会话数
            const activeSessions = sessions.sessions.filter(s => s.status === 'active');
            document.getElementById('activeSessionsCount').textContent = activeSessions.length;

            // 更新月度统计
            document.getElementById('monthlyUsage').textContent = `${stats.average_session_duration || 0}分钟`;
            document.getElementById('monthlyCost').textContent = `$${stats.total_spent.toFixed(2)}`;

            // 显示最近会话
            this.displayRecentSessions(sessions.sessions.slice(0, 5));

        } catch (error) {
            console.error('加载仪表板数据失败:', error);
            this.showNotification('加载数据失败', 'error');
        }
    }

    // 显示最近会话
    displayRecentSessions(sessions) {
        const container = document.getElementById('recentSessions');

        if (sessions.length === 0) {
            container.innerHTML = `
                <div class="text-center py-4">
                    <i class="fas fa-inbox fa-3x text-muted mb-3"></i>
                    <p class="text-muted">暂无会话记录</p>
                    <button class="btn btn-primary" onclick="app.showCreateSessionModal()">
                        <i class="fas fa-plus me-2"></i>创建第一个会话
                    </button>
                </div>
            `;
            return;
        }

        container.innerHTML = sessions.map(session => `
            <div class="session-card">
                <div class="session-header">
                    <div>
                        <div class="session-id">会话 ID: ${session.id}</div>
                        <span class="status-badge status-${session.status}">
                            ${this.getStatusText(session.status)}
                        </span>
                    </div>
                    <div>
                        ${session.status === 'active' ? `
                            <button class="btn btn-sm btn-primary me-2" onclick="window.open('${session.web_url}', '_blank')">
                                <i class="fas fa-external-link-alt"></i> 打开
                            </button>
                            <button class="btn btn-sm btn-danger" onclick="app.terminateSession('${session.id}')">
                                <i class="fas fa-stop"></i> 结束
                            </button>
                        ` : ''}
                    </div>
                </div>
                <div class="session-info">
                    <div class="info-item">
                        <div class="info-label">开始时间</div>
                        <div class="info-value">${new Date(session.start_time).toLocaleString()}</div>
                    </div>
                    <div class="info-item">
                        <div class="info-label">持续时间</div>
                        <div class="info-value">${session.duration || 0} 分钟</div>
                    </div>
                    <div class="info-item">
                        <div class="info-label">费用</div>
                        <div class="info-value">$${session.cost.toFixed(2)}</div>
                    </div>
                </div>
            </div>
        `).join('');
    }

    // 加载会话数据
    async loadSessionsData() {
        try {
            const response = await api.getSessionsList();
            this.displaySessionsList(response.sessions);
        } catch (error) {
            console.error('加载会话数据失败:', error);
            this.showNotification('加载会话数据失败', 'error');
        }
    }

    // 显示会话列表
    displaySessionsList(sessions) {
        const container = document.getElementById('sessionsList');

        if (sessions.length === 0) {
            container.innerHTML = `
                <div class="text-center py-5">
                    <i class="fas fa-inbox fa-3x text-muted mb-3"></i>
                    <h5 class="text-muted">暂无会话记录</h5>
                    <p class="text-muted">创建您的第一个Claude Code终端会话</p>
                    <button class="btn btn-primary" onclick="app.showCreateSessionModal()">
                        <i class="fas fa-plus me-2"></i>创建新会话
                    </button>
                </div>
            `;
            return;
        }

        container.innerHTML = `
            <div class="table-responsive">
                <table class="table table-hover">
                    <thead>
                        <tr>
                            <th>会话ID</th>
                            <th>状态</th>
                            <th>开始时间</th>
                            <th>持续时间</th>
                            <th>费用</th>
                            <th>操作</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${sessions.map(session => `
                            <tr>
                                <td>
                                    <code>${session.id.substring(0, 8)}...</code>
                                </td>
                                <td>
                                    <span class="status-badge status-${session.status}">
                                        ${this.getStatusText(session.status)}
                                    </span>
                                </td>
                                <td>${new Date(session.start_time).toLocaleString()}</td>
                                <td>${session.duration || 0} 分钟</td>
                                <td>$${session.cost.toFixed(2)}</td>
                                <td>
                                    ${session.status === 'active' ? `
                                        <button class="btn btn-sm btn-primary me-1" onclick="window.open('${session.web_url}', '_blank')" title="打开终端">
                                            <i class="fas fa-external-link-alt"></i>
                                        </button>
                                        <button class="btn btn-sm btn-warning me-1" onclick="app.showExtendSessionModal('${session.id}')" title="延长时间">
                                            <i class="fas fa-clock"></i>
                                        </button>
                                        <button class="btn btn-sm btn-danger" onclick="app.terminateSession('${session.id}')" title="结束会话">
                                            <i class="fas fa-stop"></i>
                                        </button>
                                    ` : `
                                        <button class="btn btn-sm btn-info" onclick="app.showSessionDetails('${session.id}')" title="查看详情">
                                            <i class="fas fa-info-circle"></i>
                                        </button>
                                    `}
                                </td>
                            </tr>
                        `).join('')}
                    </tbody>
                </table>
            </div>
        `;
    }

    // 加载账单数据
    async loadBillingData() {
        try {
            const [balance, records, stats] = await Promise.all([
                api.getBalance(),
                api.getBillingRecords(),
                api.getUsageStatistics('month')
            ]);

            // 更新余额显示
            document.getElementById('currentBalance').textContent = `$${balance.balance.toFixed(2)}`;

            // 显示使用统计
            document.getElementById('usageStats').innerHTML = `
                <div class="row">
                    <div class="col-6">
                        <small class="text-muted">本月支出</small>
                        <div class="h5">$${stats.total_spent.toFixed(2)}</div>
                    </div>
                    <div class="col-6">
                        <small class="text-muted">本月会话</small>
                        <div class="h5">${stats.total_sessions}</div>
                    </div>
                </div>
            `;

            // 显示账单记录
            this.displayBillingRecords(records.records);

        } catch (error) {
            console.error('加载账单数据失败:', error);
            this.showNotification('加载账单数据失败', 'error');
        }
    }

    // 显示账单记录
    displayBillingRecords(records) {
        const container = document.getElementById('billingRecords');

        if (records.length === 0) {
            container.innerHTML = `
                <div class="text-center py-4">
                    <i class="fas fa-receipt fa-3x text-muted mb-3"></i>
                    <p class="text-muted">暂无账单记录</p>
                </div>
            `;
            return;
        }

        container.innerHTML = `
            <div class="table-responsive">
                <table class="table billing-table">
                    <thead>
                        <tr>
                            <th>时间</th>
                            <th>描述</th>
                            <th>金额</th>
                            <th>类型</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${records.map(record => `
                            <tr>
                                <td>${new Date(record.created_at).toLocaleString()}</td>
                                <td>${record.description}</td>
                                <td class="${record.amount > 0 ? 'amount-positive' : 'amount-negative'}">
                                    ${record.amount > 0 ? '+' : ''}$${Math.abs(record.amount).toFixed(2)}
                                </td>
                                <td>
                                    <span class="badge ${record.type === 'topup' ? 'bg-success' : 'bg-danger'}">
                                        ${record.type === 'topup' ? '充值' : '消费'}
                                    </span>
                                </td>
                            </tr>
                        `).join('')}
                    </tbody>
                </table>
            </div>
        `;
    }

    // 加载设置数据
    async loadSettingsData() {
        if (this.currentUser) {
            document.getElementById('settingsEmail').value = this.currentUser.email;
        }
    }

    // 显示创建会话模态框
    async showCreateSessionModal() {
        try {
            const pricing = await api.getPricing();
            document.getElementById('currentRate').textContent = pricing.per_minute.toFixed(2);

            const modal = new bootstrap.Modal(document.getElementById('createSessionModal'));
            modal.show();
        } catch (error) {
            this.showNotification('无法获取价格信息', 'error');
        }
    }

    // 创建会话
    async createSession() {
        try {
            const claudeApiKey = document.getElementById('sessionClaudeKey').value;

            this.showLoading('confirmCreateSession');
            const response = await api.createSession({
                claude_api_key: claudeApiKey || undefined
            });

            const modal = bootstrap.Modal.getInstance(document.getElementById('createSessionModal'));
            modal.hide();

            this.showNotification('会话创建成功！', 'success');

            // 询问是否立即打开
            if (confirm('会话已创建成功，是否立即打开终端？')) {
                window.open(response.session.web_url, '_blank');
            }

            // 刷新数据
            if (this.currentTab === 'dashboard') {
                await this.loadDashboardData();
            } else if (this.currentTab === 'sessions') {
                await this.loadSessionsData();
            }

        } catch (error) {
            this.showNotification(error.message, 'error');
        } finally {
            this.hideLoading('confirmCreateSession');
        }
    }

    // 终止会话
    async terminateSession(sessionId) {
        if (!confirm('确定要结束这个会话吗？会话结束后无法恢复。')) {
            return;
        }

        try {
            const response = await api.terminateSession(sessionId);
            this.showNotification(`会话已结束，费用: $${response.session.cost.toFixed(2)}`, 'info');

            // 刷新数据
            if (this.currentTab === 'dashboard') {
                await this.loadDashboardData();
            } else if (this.currentTab === 'sessions') {
                await this.loadSessionsData();
            }

        } catch (error) {
            this.showNotification(error.message, 'error');
        }
    }

    // 显示充值模态框
    showTopupModal() {
        const modal = new bootstrap.Modal(document.getElementById('topupModal'));
        modal.show();
    }

    // 执行充值
    async performTopup() {
        const amount = parseFloat(document.getElementById('topupAmount').value);
        const paymentMethod = document.getElementById('paymentMethod').value;

        if (!amount || amount < 5 || amount > 1000) {
            this.showNotification('充值金额必须在5-1000美元之间', 'error');
            return;
        }

        if (!paymentMethod) {
            this.showNotification('请选择支付方式', 'error');
            return;
        }

        try {
            this.showLoading('confirmTopup');

            // TODO: 这里应该集成真实的支付流程
            await api.topupAccount(amount, paymentMethod);

            const modal = bootstrap.Modal.getInstance(document.getElementById('topupModal'));
            modal.hide();

            this.showNotification(`充值成功！已添加 $${amount.toFixed(2)} 到您的账户`, 'success');

            // 刷新数据
            await this.loadDashboardData();
            if (this.currentTab === 'billing') {
                await this.loadBillingData();
            }

        } catch (error) {
            this.showNotification(error.message, 'error');
        } finally {
            this.hideLoading('confirmTopup');
        }
    }

    // 处理设置更新
    async handleSettingsUpdate(e) {
        e.preventDefault();

        const claudeApiKey = document.getElementById('settingsClaudeKey').value;
        const anthropicBaseUrl = this.getSelectedBaseUrl('settingsBaseUrl', 'settingsCustomBaseUrl');

        if (!claudeApiKey && !anthropicBaseUrl) {
            this.showNotification('请至少输入一项设置', 'error');
            return;
        }

        try {
            this.showLoading('settingsForm');
            const updateData = {};
            if (claudeApiKey) updateData.claude_api_key = claudeApiKey;
            if (anthropicBaseUrl) updateData.anthropic_base_url = anthropicBaseUrl;

            await api.updateProfile(updateData);
            this.showNotification('设置更新成功！', 'success');

            // 清空输入框
            document.getElementById('settingsClaudeKey').value = '';
            document.getElementById('settingsBaseUrl').value = '';
            document.getElementById('settingsCustomBaseUrl').style.display = 'none';

        } catch (error) {
            this.showNotification(error.message, 'error');
        } finally {
            this.hideLoading('settingsForm');
        }
    }

    // 获取状态文本
    getStatusText(status) {
        const statusMap = {
            'active': '活跃',
            'ended': '已结束',
            'expired': '已过期'
        };
        return statusMap[status] || status;
    }

    // 处理API端点选择
    handleBaseUrlChange(event, customInputId) {
        const selectValue = event.target.value;
        const customInput = document.getElementById(customInputId);

        if (selectValue === 'custom') {
            customInput.style.display = 'block';
            customInput.required = true;
        } else {
            customInput.style.display = 'none';
            customInput.required = false;
            customInput.value = '';
        }
    }

    // 获取选择的API端点URL
    getSelectedBaseUrl(selectId, customInputId) {
        const selectElement = document.getElementById(selectId);
        const customInput = document.getElementById(customInputId);

        if (selectElement.value === 'custom') {
            return customInput.value;
        } else {
            return selectElement.value;
        }
    }

    // 显示通知
    showNotification(message, type = 'info') {
        const types = {
            'success': 'alert-success',
            'error': 'alert-danger',
            'warning': 'alert-warning',
            'info': 'alert-info'
        };

        const notification = document.createElement('div');
        notification.className = `alert ${types[type]} alert-dismissible fade show`;
        notification.innerHTML = `
            ${message}
            <button type="button" class="btn-close" data-bs-dismiss="alert"></button>
        `;

        // 添加到通知容器
        let container = document.querySelector('.notification');
        if (!container) {
            container = document.createElement('div');
            container.className = 'notification';
            document.body.appendChild(container);
        }

        container.appendChild(notification);

        // 自动消失
        setTimeout(() => {
            if (notification.parentNode) {
                notification.remove();
            }
        }, 5000);
    }

    // 显示加载状态
    showLoading(elementId) {
        const element = document.getElementById(elementId);
        const originalText = element.textContent;
        element.dataset.originalText = originalText;
        element.disabled = true;
        element.innerHTML = '<span class="loading-spinner me-2"></span>处理中...';
    }

    // 隐藏加载状态
    hideLoading(elementId) {
        const element = document.getElementById(elementId);
        element.disabled = false;
        element.textContent = element.dataset.originalText || '确认';
    }

    // 设置定期更新
    setupPeriodicUpdates() {
        // 每30秒更新一次仪表板数据（如果当前在仪表板页面）
        setInterval(() => {
            if (this.currentTab === 'dashboard' && this.currentUser) {
                this.loadDashboardData();
            }
        }, 30000);

        // 每5分钟检查一次token有效性
        setInterval(async () => {
            if (this.currentUser && api.token) {
                try {
                    await api.verifyToken();
                } catch (error) {
                    console.warn('Token验证失败，尝试刷新:', error);
                    try {
                        await api.refreshToken();
                    } catch (refreshError) {
                        console.error('Token刷新失败:', refreshError);
                        this.showNotification('登录已过期，请重新登录', 'warning');
                        this.handleLogout();
                    }
                }
            }
        }, 5 * 60 * 1000);
    }
}

// 初始化应用
document.addEventListener('DOMContentLoaded', () => {
    window.app = new ClaudeTTYApp();
});