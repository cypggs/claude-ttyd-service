// API客户端类
class APIClient {
    constructor() {
        this.baseURL = '/api';
        this.token = localStorage.getItem('auth_token');
    }

    // 设置认证令牌
    setToken(token) {
        this.token = token;
        if (token) {
            localStorage.setItem('auth_token', token);
        } else {
            localStorage.removeItem('auth_token');
        }
    }

    // 获取请求头
    getHeaders(includeAuth = true) {
        const headers = {
            'Content-Type': 'application/json'
        };

        if (includeAuth && this.token) {
            headers['Authorization'] = `Bearer ${this.token}`;
        }

        return headers;
    }

    // 通用请求方法
    async request(endpoint, options = {}) {
        const url = `${this.baseURL}${endpoint}`;
        const config = {
            headers: this.getHeaders(options.auth !== false),
            ...options
        };

        try {
            const response = await fetch(url, config);
            const data = await response.json();

            if (!response.ok) {
                throw new Error(data.error || '请求失败');
            }

            return data;
        } catch (error) {
            console.error('API请求失败:', error);
            throw error;
        }
    }

    // GET请求
    async get(endpoint, options = {}) {
        return this.request(endpoint, { method: 'GET', ...options });
    }

    // POST请求
    async post(endpoint, data = {}, options = {}) {
        return this.request(endpoint, {
            method: 'POST',
            body: JSON.stringify(data),
            ...options
        });
    }

    // PUT请求
    async put(endpoint, data = {}, options = {}) {
        return this.request(endpoint, {
            method: 'PUT',
            body: JSON.stringify(data),
            ...options
        });
    }

    // DELETE请求
    async delete(endpoint, options = {}) {
        return this.request(endpoint, { method: 'DELETE', ...options });
    }

    // 认证相关API
    async register(userData) {
        return this.post('/auth/register', userData, { auth: false });
    }

    async login(credentials) {
        const data = await this.post('/auth/login', credentials, { auth: false });
        if (data.token) {
            this.setToken(data.token);
        }
        return data;
    }

    async logout() {
        try {
            await this.post('/auth/logout');
        } finally {
            this.setToken(null);
        }
    }

    async verifyToken() {
        return this.get('/auth/verify');
    }

    async refreshToken() {
        const data = await this.post('/auth/refresh');
        if (data.token) {
            this.setToken(data.token);
        }
        return data;
    }

    // 用户相关API
    async getUserProfile() {
        return this.get('/users/profile');
    }

    async updateProfile(profileData) {
        return this.put('/users/profile', profileData);
    }

    // 会话相关API
    async createSession(sessionData = {}) {
        return this.post('/sessions/create', sessionData);
    }

    async getSessionsList() {
        return this.get('/sessions/list');
    }

    async getSession(sessionId) {
        return this.get(`/sessions/${sessionId}`);
    }

    async terminateSession(sessionId) {
        return this.post(`/sessions/${sessionId}/terminate`);
    }

    async extendSession(sessionId, minutes) {
        return this.post(`/sessions/${sessionId}/extend`, { minutes });
    }

    // 账单相关API
    async getBalance() {
        return this.get('/billing/balance');
    }

    async topupAccount(amount, paymentMethod) {
        return this.post('/billing/topup', { amount, payment_method: paymentMethod });
    }

    async getBillingRecords(page = 1, limit = 20) {
        return this.get(`/billing/records?page=${page}&limit=${limit}`);
    }

    async getUsageStatistics(period = 'month') {
        return this.get(`/billing/statistics?period=${period}`);
    }

    async getPricing() {
        return this.get('/billing/pricing');
    }

    async purchasePackage(packageName, paymentMethod) {
        return this.post(`/billing/package/${packageName}`, { payment_method: paymentMethod });
    }
}

// 创建全局API客户端实例
const api = new APIClient();

// 导出API客户端
window.api = api;