// ========================================
// Hotel Concierge Web App - Main JavaScript
// ========================================

// Global Configuration
const APP_CONFIG = {
    API_BASE_URL: window.location.origin,
    MESSAGE_LIMIT: 500,
    TYPING_DELAY: 1000,
    TOAST_DURATION: 3000,
    AUTO_SAVE_INTERVAL: 30000,
    MAX_RECONNECT_ATTEMPTS: 3,
    ANIMATION_DURATION: 300
};

// ========================================
// Application State Management
// ========================================

class AppState {
    constructor() {
        this.currentUser = this.getStoredItem('guestName') || 'Valued Guest';
        this.messageHistory = [];
        this.isTyping = false;
        this.isConnected = true;
        this.adminToken = null;
        this.currentView = 'chat';
        this.reconnectAttempts = 0;
    }

    // Use in-memory storage instead of localStorage for Claude.ai compatibility
    getStoredItem(key) {
        return window.appStorage ? window.appStorage[key] : null;
    }

    setStoredItem(key, value) {
        if (!window.appStorage) window.appStorage = {};
        window.appStorage[key] = value;
    }

    setUser(name) {
        this.currentUser = name;
        this.setStoredItem('guestName', name);
    }

    addMessage(message) {
        this.messageHistory.push({
            ...message,
            timestamp: new Date().toISOString()
        });
        this.saveToStorage();
    }

    saveToStorage() {
        try {
            const recentMessages = this.messageHistory.slice(-50);
            this.setStoredItem('messageHistory', JSON.stringify(recentMessages));
        } catch (e) {
            console.warn('Failed to save message history:', e);
        }
    }

    loadFromStorage() {
        try {
            const saved = this.getStoredItem('messageHistory');
            if (saved) {
                this.messageHistory = JSON.parse(saved);
            }
        } catch (e) {
            console.warn('Failed to load message history:', e);
        }
    }
}

// Initialize app state
const appState = new AppState();

// ========================================
// API Service Layer
// ========================================

class APIService {
    constructor(baseURL = APP_CONFIG.API_BASE_URL) {
        this.baseURL = baseURL;
    }

    async request(endpoint, options = {}) {
        try {
            const response = await fetch(`${this.baseURL}${endpoint}`, {
                ...options,
                headers: {
                    'Content-Type': 'application/json',
                    ...options.headers
                }
            });

            if (!response.ok) {
                throw new Error(`HTTP error! status: ${response.status}`);
            }

            return await response.json();
        } catch (error) {
            console.error('API Request failed:', error);
            throw error;
        }
    }

    // Chat endpoints
    async sendMessage(message, guestName) {
        return this.request('/chat', {
            method: 'POST',
            body: JSON.stringify({ message, guest_name: guestName })
        });
    }

    async getBookingHistory() {
        return this.request('/booking-history');
    }

    async getTaskHistory() {
        return this.request('/task-history');
    }

    // Admin endpoints
    async adminLogin(username, password) {
        return this.request('/admin/authenticate', {
            method: 'POST',
            body: JSON.stringify({ username, password })
        });
    }

    async getAdminBookings(token) {
        return this.request('/admin/booking-history', {
            headers: { 'Authorization': token }
        });
    }

    async getAdminTasks(token) {
        return this.request('/admin/task-history', {
            headers: { 'Authorization': token }
        });
    }

    async deleteBooking(bookingId, token) {
        return this.request(`/admin/booking/${bookingId}`, {
            method: 'DELETE',
            headers: { 'Authorization': token }
        });
    }

    async updateBookingStatus(bookingId, status, token) {
        return this.request(`/admin/booking/${bookingId}/status`, {
            method: 'PUT',
            headers: { 'Authorization': token },
            body: JSON.stringify({ status })
        });
    }

    async deleteTask(taskId, token) {
        return this.request(`/admin/task/${taskId}`, {
            method: 'DELETE',
            headers: { 'Authorization': token }
        });
    }

    async updateTaskStatus(taskId, status, token) {
        return this.request(`/admin/task/${taskId}/status`, {
            method: 'PUT',
            headers: { 'Authorization': token },
            body: JSON.stringify({ status })
        });
    }

    async uploadPDF(file, token) {
        const formData = new FormData();
        formData.append('file', file);

        return fetch(`${this.baseURL}/admin/upload-pdf`, {
            method: 'POST',
            headers: { 'Authorization': token },
            body: formData
        }).then(res => res.json());
    }

    async getConversationHistory(token) {
        return this.request('/admin/conversation-history', {
            headers: { 'Authorization': token }
        });
    }

    async clearConversation(token) {
        return this.request('/admin/clear-conversation', {
            method: 'POST',
            headers: { 'Authorization': token }
        });
    }

    async checkHealth() {
        return this.request('/health');
    }
}

// Initialize API service
const api = new APIService();

// ========================================
// UI Components and Helpers
// ========================================

class UIHelpers {
    static formatTime(date) {
        return new Date(date).toLocaleTimeString('en-US', {
            hour: '2-digit',
            minute: '2-digit',
            hour12: true
        });
    }

    static formatDate(date) {
        return new Date(date).toLocaleDateString('en-US', {
            month: 'short',
            day: 'numeric',
            year: 'numeric'
        });
    }

    static escapeHtml(text) {
        const div = document.createElement('div');
        div.textContent = text;
        return div.innerHTML;
    }

    static generateId() {
        return 'id_' + Math.random().toString(36).substr(2, 9);
    }

    static debounce(func, wait) {
        let timeout;
        return function executedFunction(...args) {
            const later = () => {
                clearTimeout(timeout);
                func(...args);
            };
            clearTimeout(timeout);
            timeout = setTimeout(later, wait);
        };
    }

    static throttle(func, limit) {
        let inThrottle;
        return function(...args) {
            if (!inThrottle) {
                func.apply(this, args);
                inThrottle = true;
                setTimeout(() => inThrottle = false, limit);
            }
        };
    }

    static sanitizeInput(input) {
        return input.replace(/[<>'"&]/g, function(char) {
            const map = {
                '<': '&lt;',
                '>': '&gt;',
                "'": '&#39;',
                '"': '&quot;',
                '&': '&amp;'
            };
            return map[char];
        });
    }
}

// ========================================
// Toast Notification System
// ========================================

class ToastManager {
    constructor() {
        this.container = this.createContainer();
    }

    createContainer() {
        let container = document.querySelector('.toast-container');
        if (!container) {
            container = document.createElement('div');
            container.className = 'toast-container';
            container.style.cssText = `
                position: fixed;
                top: 20px;
                right: 20px;
                z-index: 10000;
                pointer-events: none;
            `;
            
            // Add CSS for toasts
            const style = document.createElement('style');
            style.textContent = `
                .toast {
                    background: white;
                    border-radius: 8px;
                    padding: 12px 16px;
                    margin-bottom: 10px;
                    box-shadow: 0 4px 12px rgba(0,0,0,0.15);
                    display: flex;
                    align-items: center;
                    gap: 8px;
                    min-width: 300px;
                    pointer-events: auto;
                    transform: translateX(400px);
                    transition: transform 0.3s ease;
                }
                
                .toast.show {
                    transform: translateX(0);
                }
                
                .toast.removing {
                    transform: translateX(400px);
                }
                
                .toast.success {
                    border-left: 4px solid #4CAF50;
                }
                
                .toast.error {
                    border-left: 4px solid #f44336;
                }
                
                .toast.warning {
                    border-left: 4px solid #ff9800;
                }
                
                .toast.info {
                    border-left: 4px solid #2196F3;
                }
                
                .toast-icon {
                    font-weight: bold;
                    font-size: 16px;
                }
                
                .toast-message {
                    flex: 1;
                    font-size: 14px;
                }
                
                .toast-close {
                    background: none;
                    border: none;
                    font-size: 18px;
                    cursor: pointer;
                    padding: 0;
                    width: 20px;
                    height: 20px;
                    display: flex;
                    align-items: center;
                    justify-content: center;
                    opacity: 0.6;
                }
                
                .toast-close:hover {
                    opacity: 1;
                }
            `;
            document.head.appendChild(style);
            
            document.body.appendChild(container);
        }
        return container;
    }

    show(message, type = 'info', duration = APP_CONFIG.TOAST_DURATION) {
        const toast = document.createElement('div');
        toast.className = `toast ${type}`;
        toast.innerHTML = `
            <span class="toast-icon">${this.getIcon(type)}</span>
            <span class="toast-message">${UIHelpers.sanitizeInput(message)}</span>
            <button class="toast-close" onclick="this.parentElement.remove()">×</button>
        `;

        this.container.appendChild(toast);
        
        // Trigger animation
        requestAnimationFrame(() => {
            toast.classList.add('show');
        });

        // Auto remove
        setTimeout(() => {
            toast.classList.add('removing');
            setTimeout(() => {
                if (toast.parentNode) {
                    toast.remove();
                }
            }, APP_CONFIG.ANIMATION_DURATION);
        }, duration);

        return toast;
    }

    getIcon(type) {
        const icons = {
            success: '✓',
            error: '✗',
            warning: '⚠',
            info: 'ℹ'
        };
        return icons[type] || icons.info;
    }

    success(message) {
        return this.show(message, 'success');
    }

    error(message) {
        return this.show(message, 'error');
    }

    warning(message) {
        return this.show(message, 'warning');
    }

    info(message) {
        return this.show(message, 'info');
    }
}

// Initialize toast manager
const toast = new ToastManager();

// ========================================
// Chat Interface Management
// ========================================

class ChatManager {
    constructor() {
        this.messagesContainer = document.getElementById('chatMessages');
        this.messageInput = document.getElementById('messageInput');
        this.sendBtn = document.getElementById('sendBtn');
        this.guestNameInput = document.getElementById('guestName');
        this.typingIndicator = document.getElementById('typingIndicator');
        
        this.initializeEventListeners();
        this.loadSavedMessages();
    }

    initializeEventListeners() {
        // Send button click
        if (this.sendBtn) {
            this.sendBtn.addEventListener('click', () => this.sendMessage());
        }

        // Enter key in message input
        if (this.messageInput) {
            this.messageInput.addEventListener('keypress', (e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    this.sendMessage();
                }
            });

            // Character counter
            this.messageInput.addEventListener('input', () => {
                this.updateCharacterCount();
            });
        }

        // Guest name change
        if (this.guestNameInput) {
            this.guestNameInput.addEventListener('change', (e) => {
                appState.setUser(e.target.value);
            });
            
            // Set initial value
            this.guestNameInput.value = appState.currentUser;
        }
    }

    updateCharacterCount() {
        const count = this.messageInput.value.length;
        const maxLength = APP_CONFIG.MESSAGE_LIMIT;
        
        if (count > maxLength * 0.9) {
            this.messageInput.style.borderColor = '#ff9800';
            this.messageInput.style.borderWidth = '2px';
        } else {
            this.messageInput.style.borderColor = '';
            this.messageInput.style.borderWidth = '';
        }
    }

    async sendMessage() {
        const message = this.messageInput.value.trim();
        const guestName = this.guestNameInput.value || 'Valued Guest';

        if (!message) {
            this.messageInput.focus();
            return;
        }

        if (message.length > APP_CONFIG.MESSAGE_LIMIT) {
            toast.warning(`Message too long! Please keep it under ${APP_CONFIG.MESSAGE_LIMIT} characters.`);
            return;
        }

        // Disable inputs
        this.setInputsEnabled(false);

        // Add user message to chat
        this.addMessageToChat(message, 'user', guestName);
        
        // Clear input
        this.messageInput.value = '';
        this.updateCharacterCount();

        // Show typing indicator
        this.showTypingIndicator(true);

        try {
            // Send message to API
            const response = await api.sendMessage(message, guestName);

            // Simulate typing delay for better UX
            setTimeout(() => {
                this.showTypingIndicator(false);
                this.addMessageToChat(response.response, 'bot', 'Concierge');
                
                // Save to state
                appState.addMessage({
                    content: response.response,
                    type: 'bot',
                    sender: 'Concierge'
                });
            }, APP_CONFIG.TYPING_DELAY);

        } catch (error) {
            this.showTypingIndicator(false);
            this.addMessageToChat(
                'I apologize, but I encountered an issue. Please try again in a moment.',
                'bot',
                'System'
            );
            toast.error('Failed to send message. Please try again.');
            console.error('Chat error:', error);
        } finally {
            this.setInputsEnabled(true);
            this.messageInput.focus();
        }
    }

    addMessageToChat(content, type, sender) {
        if (!this.messagesContainer) return;

        const messageDiv = document.createElement('div');
        messageDiv.className = `message ${type}`;
        messageDiv.style.opacity = '0';
        messageDiv.style.transform = 'translateY(20px)';
        
        const timestamp = UIHelpers.formatTime(new Date());
        
        messageDiv.innerHTML = `
            <div>${UIHelpers.sanitizeInput(content)}</div>
            <div class="timestamp">${UIHelpers.sanitizeInput(sender)} • ${timestamp}</div>
        `;

        this.messagesContainer.appendChild(messageDiv);
        
        // Animate in
        requestAnimationFrame(() => {
            messageDiv.style.transition = 'all 0.3s ease';
            messageDiv.style.opacity = '1';
            messageDiv.style.transform = 'translateY(0)';
        });

        // Scroll to bottom
        this.scrollToBottom();

        // Save to state
        appState.addMessage({ content, type, sender });
    }

    showTypingIndicator(show) {
        if (this.typingIndicator) {
            this.typingIndicator.style.display = show ? 'block' : 'none';
            if (show) {
                this.scrollToBottom();
            }
        }
    }

    scrollToBottom() {
        if (this.messagesContainer) {
            this.messagesContainer.scrollTop = this.messagesContainer.scrollHeight;
        }
    }

    setInputsEnabled(enabled) {
        if (this.messageInput) {
            this.messageInput.disabled = !enabled;
        }
        if (this.sendBtn) {
            this.sendBtn.disabled = !enabled;
            this.sendBtn.textContent = enabled ? 'Send 📤' : 'Sending...';
        }
    }

    loadSavedMessages() {
        appState.loadFromStorage();
        
        // Only load last few messages to avoid clutter
        const recentMessages = appState.messageHistory.slice(-5);
        
        recentMessages.forEach(msg => {
            if (msg.content && msg.type) {
                this.addMessageToChat(msg.content, msg.type, msg.sender || 'Unknown');
            }
        });
    }

    clearChat() {
        if (this.messagesContainer) {
            this.messagesContainer.innerHTML = '';
        }
        appState.messageHistory = [];
        appState.saveToStorage();
    }
}

// ========================================
// Quick Actions Management
// ========================================

class QuickActionsManager {
    constructor() {
        this.setupQuickActions();
    }

    setupQuickActions() {
        // Quick message buttons are handled inline in HTML
        // This is for additional functionality if needed
    }

    sendQuickMessage(message) {
        const chatManager = window.chatManager;
        if (chatManager && chatManager.messageInput) {
            chatManager.messageInput.value = message;
            chatManager.sendMessage();
        }
    }
}

// Make sendQuickMessage globally available
window.sendQuickMessage = function(message) {
    const quickActions = new QuickActionsManager();
    quickActions.sendQuickMessage(message);
};

// ========================================
// Activity Panel Management
// ========================================

class ActivityManager {
    constructor() {
        this.activityContent = document.getElementById('activityContent');
    }

    async loadMyBookings() {
        try {
            this.showLoading();
            const data = await api.getBookingHistory();
            
            if (data.bookings && data.bookings.length > 0) {
                this.displayBookings(data.bookings);
            } else {
                this.showNoData('No recent bookings found');
            }
        } catch (error) {
            this.showError('Failed to load bookings');
            console.error('Bookings error:', error);
        }
    }

    async loadMyTasks() {
        try {
            this.showLoading();
            const data = await api.getTaskHistory();
            
            if (data.tasks && data.tasks.length > 0) {
                this.displayTasks(data.tasks);
            } else {
                this.showNoData('No recent requests found');
            }
        } catch (error) {
            this.showError('Failed to load requests');
            console.error('Tasks error:', error);
        }
    }

    displayBookings(bookings) {
        const html = `
            <h4 style="margin-bottom: 10px; color: #333;">My Recent Bookings:</h4>
            ${bookings.map(booking => `
                <div class="history-item ${booking.status}">
                    <strong>${UIHelpers.escapeHtml(booking.service_type || 'General Service')}</strong><br>
                    Status: <span class="status-badge ${booking.status}">${booking.status}</span>
                    <br><small>${UIHelpers.formatDate(booking.booking_date)}</small>
                </div>
            `).join('')}
        `;
        this.activityContent.innerHTML = html;
    }

    displayTasks(tasks) {
        const html = `
            <h4 style="margin-bottom: 10px; color: #333;">My Recent Requests:</h4>
            ${tasks.map(task => `
                <div class="history-item ${task.status}">
                    <strong>${(task.priority || 'medium').toUpperCase()} Priority</strong><br>
                    Status: <span class="status-badge ${task.status}">${task.status}</span>
                    <br><small>${UIHelpers.formatDate(task.created_date)}</small>
                </div>
            `).join('')}
        `;
        this.activityContent.innerHTML = html;
    }

    showLoading() {
        this.activityContent.innerHTML = `
            <div class="loading-spinner" style="text-align: center; padding: 20px;">
                <div style="border: 3px solid #f3f3f3; border-top: 3px solid #4CAF50; border-radius: 50%; width: 30px; height: 30px; animation: spin 1s linear infinite; margin: 0 auto;"></div>
                <style>
                    @keyframes spin { 0% { transform: rotate(0deg); } 100% { transform: rotate(360deg); } }
                </style>
                <p style="margin-top: 10px; color: #666;">Loading...</p>
            </div>
        `;
    }

    showError(message) {
        this.activityContent.innerHTML = `
            <div class="alert error" style="color: #f44336; background: #ffebee; padding: 10px; border-radius: 5px; text-align: center;">
                ${UIHelpers.sanitizeInput(message)}
            </div>
        `;
    }

    showNoData(message) {
        this.activityContent.innerHTML = `
            <div class="history-item" style="text-align: center; color: #666; font-style: italic;">
                ${UIHelpers.sanitizeInput(message)}
            </div>
        `;
    }
}

// Make activity functions globally available
window.loadMyBookings = async function() {
    const activityManager = new ActivityManager();
    await activityManager.loadMyBookings();
};

window.loadMyTasks = async function() {
    const activityManager = new ActivityManager();
    await activityManager.loadMyTasks();
};

// ========================================
// Admin Panel Management
// ========================================

class AdminManager {
    constructor() {
        this.token = this.getStoredToken();
        this.setupAdminEventListeners();
    }

    getStoredToken() {
        // Use in-memory storage instead of sessionStorage
        return window.adminSession ? window.adminSession.token : null;
    }

    setStoredToken(token) {
        if (!window.adminSession) window.adminSession = {};
        window.adminSession.token = token;
    }

    removeStoredToken() {
        if (window.adminSession) {
            delete window.adminSession.token;
        }
    }

    setupAdminEventListeners() {
        // Login form
        const loginForm = document.getElementById('adminLoginForm');
        if (loginForm) {
            loginForm.addEventListener('submit', (e) => this.handleLogin(e));
        }

        // Logout button
        const logoutBtn = document.getElementById('logoutBtn');
        if (logoutBtn) {
            logoutBtn.addEventListener('click', () => this.handleLogout());
        }

        // PDF upload
        const pdfUpload = document.getElementById('pdfUpload');
        if (pdfUpload) {
            pdfUpload.addEventListener('change', (e) => this.handlePDFUpload(e));
        }

        // Clear conversation button
        const clearConversationBtn = document.getElementById('clearConversationBtn');
        if (clearConversationBtn) {
            clearConversationBtn.addEventListener('click', () => this.clearConversation());
        }

        // Load conversation history button
        const loadConversationBtn = document.getElementById('loadConversationBtn');
        if (loadConversationBtn) {
            loadConversationBtn.addEventListener('click', () => this.loadConversationHistory());
        }

        // Auto-load dashboard if we're on admin page and have token
        if (window.location.pathname.includes('/admin') && this.token && !window.location.pathname.includes('/login')) {
            this.loadAdminDashboard();
        }

        // Check if we're on admin page and don't have token
        if (window.location.pathname.includes('/admin') && !this.token && !window.location.pathname.includes('/login')) {
            this.redirectToLogin();
        }
    }

    async handleLogin(event) {
        event.preventDefault();
        
        const username = document.getElementById('username').value;
        const password = document.getElementById('password').value;
        const submitBtn = event.target.querySelector('button[type="submit"]');

        if (!username || !password) {
            toast.warning('Please enter both username and password');
            return;
        }

        // Show loading state
        const originalText = submitBtn.textContent;
        submitBtn.textContent = 'Logging in...';
        submitBtn.disabled = true;

        try {
            const response = await api.adminLogin(username, password);
            
            if (response.success) {
                this.setStoredToken(response.token);
                this.token = response.token;
                toast.success('Login successful!');
                
                // Redirect to admin panel
                setTimeout(() => {
                    window.location.href = '/admin';
                }, 1000);
            } else {
                toast.error('Invalid credentials');
            }
        } catch (error) {
            toast.error('Login failed. Please check your connection and try again.');
            console.error('Login error:', error);
        } finally {
            submitBtn.textContent = originalText;
            submitBtn.disabled = false;
        }
    }

    handleLogout() {
        this.removeStoredToken();
        this.token = null;
        toast.info('Logged out successfully');
        
        setTimeout(() => {
            window.location.href = '/admin/login';
        }, 1000);
    }

    redirectToLogin() {
        if (!window.location.pathname.includes('/login')) {
            window.location.href = '/admin/login';
        }
    }

    async handlePDFUpload(event) {
        const file = event.target.files[0];
        if (!file) return;

        if (!file.name.toLowerCase().endsWith('.pdf')) {
            toast.error('Please select a valid PDF file');
            event.target.value = '';
            return;
        }

        if (file.size > 10 * 1024 * 1024) { // 10MB limit
            toast.error('File too large. Please select a PDF under 10MB.');
            event.target.value = '';
            return;
        }

        try {
            toast.info('Uploading PDF...');
            const response = await api.uploadPDF(file, this.token);
            toast.success('PDF uploaded and processed successfully!');
            event.target.value = ''; // Reset file input
        } catch (error) {
            toast.error('Failed to upload PDF. Please try again.');
            console.error('PDF upload error:', error);
        }
    }

    async loadAdminDashboard() {
        if (!this.token) {
            this.redirectToLogin();
            return;
        }

        try {
            // Show loading state
            this.showDashboardLoading(true);

            // Load bookings and tasks concurrently
            const [bookingsData, tasksData] = await Promise.all([
                api.getAdminBookings(this.token).catch(e => ({ bookings: [] })),
                api.getAdminTasks(this.token).catch(e => ({ tasks: [] }))
            ]);

            // Display data
            this.displayAdminBookings(bookingsData.bookings || []);
            this.displayAdminTasks(tasksData.tasks || []);
            this.updateDashboardStats(bookingsData.bookings || [], tasksData.tasks || []);

        } catch (error) {
            toast.error('Failed to load dashboard data');
            console.error('Dashboard error:', error);
        } finally {
            this.showDashboardLoading(false);
        }
    }

    showDashboardLoading(show) {
        const elements = ['bookingsTable', 'tasksTable'];
        elements.forEach(id => {
            const element = document.getElementById(id);
            if (element) {
                element.innerHTML = show ? 
                    '<div style="text-align: center; padding: 40px; color: #666;">Loading...</div>' : 
                    '';
            }
        });
    }

    displayAdminBookings(bookings) {
        const container = document.getElementById('bookingsTable');
        if (!container) return;

        if (!bookings.length) {
            container.innerHTML = '<div style="text-align: center; padding: 40px; color: #666;">No bookings found</div>';
            return;
        }

        const html = `
            <table class="admin-table" style="width: 100%; border-collapse: collapse;">
                <thead>
                    <tr style="background: #f5f5f5;">
                        <th style="padding: 12px; text-align: left; border-bottom: 2px solid #ddd;">ID</th>
                        <th style="padding: 12px; text-align: left; border-bottom: 2px solid #ddd;">Guest</th>
                        <th style="padding: 12px; text-align: left; border-bottom: 2px solid #ddd;">Service</th>
                        <th style="padding: 12px; text-align: left; border-bottom: 2px solid #ddd;">Date</th>
                        <th style="padding: 12px; text-align: left; border-bottom: 2px solid #ddd;">Status</th>
                        <th style="padding: 12px; text-align: left; border-bottom: 2px solid #ddd;">Actions</th>
                    </tr>
                </thead>
                <tbody>
                    ${bookings.map(booking => `
                        <tr style="border-bottom: 1px solid #eee;">
                            <td style="padding: 12px;">#${booking.id}</td>
                            <td style="padding: 12px;">${UIHelpers.escapeHtml(booking.guest_name || 'Unknown')}</td>
                            <td style="padding: 12px;">${UIHelpers.escapeHtml(booking.service_type || 'General')}</td>
                            <td style="padding: 12px;">${UIHelpers.formatDate(booking.booking_date)}</td>
                            <td style="padding: 12px;"><span class="status-badge ${booking.status}" style="padding: 4px 8px; border-radius: 12px; font-size: 12px; background: #e8f5e8; color: #2e7d32;">${booking.status}</span></td>
                            <td style="padding: 12px;" class="action-buttons">
                                <button class="action-btn edit" style="background: #2196F3; color: white; border: none; padding: 6px 12px; border-radius: 4px; margin-right: 5px; cursor: pointer;" onclick="adminManager.updateBookingStatus(${booking.id})">Edit</button>
                                <button class="action-btn delete" style="background: #f44336; color: white; border: none; padding: 6px 12px; border-radius: 4px; cursor: pointer;" onclick="adminManager.deleteBooking(${booking.id})">Delete</button>
                            </td>
                        </tr>
                    `).join('')}
                </tbody>
            </table>
        `;
        container.innerHTML = html;
    }

    displayAdminTasks(tasks) {
        const container = document.getElementById('tasksTable');
        if (!container) return;

        if (!tasks.length) {
            container.innerHTML = '<div style="text-align: center; padding: 40px; color: #666;">No tasks found</div>';
            return;
        }

        const html = `
            <table class="admin-table" style="width: 100%; border-collapse: collapse;">
                <thead>
                    <tr style="background: #f5f5f5;">
                        <th style="padding: 12px; text-align: left; border-bottom: 2px solid #ddd;">ID</th>
                        <th style="padding: 12px; text-align: left; border-bottom: 2px solid #ddd;">Description</th>
                        <th style="padding: 12px; text-align: left; border-bottom: 2px solid #ddd;">Assigned To</th>
                        <th style="padding: 12px; text-align: left; border-bottom: 2px solid #ddd;">Priority</th>
                        <th style="padding: 12px; text-align: left; border-bottom: 2px solid #ddd;">Date</th>
                        <th style="padding: 12px; text-align: left; border-bottom: 2px solid #ddd;">Status</th>
                        <th style="padding: 12px; text-align: left; border-bottom: 2px solid #ddd;">Actions</th>
                    </tr>
                </thead>
                <tbody>
                    ${tasks.map(task => `
                        <tr style="border-bottom: 1px solid #eee;">
                            <td style="padding: 12px;">#${task.id}</td>
                            <td style="padding: 12px;">${UIHelpers.escapeHtml((task.task_description || 'No description').substring(0, 50))}${task.task_description && task.task_description.length > 50 ? '...' : ''}</td>
                            <td style="padding: 12px;">${UIHelpers.escapeHtml(task.assigned_to || 'Unassigned')}</td>
                            <td style="padding: 12px;"><span class="status-badge ${task.priority}" style="padding: 4px 8px; border-radius: 12px; font-size: 12px; background: ${this.getPriorityColor(task.priority)};">${task.priority || 'medium'}</span></td>
                            <td style="padding: 12px;">${UIHelpers.formatDate(task.created_date)}</td>
                            <td style="padding: 12px;"><span class="status-badge ${task.status}" style="padding: 4px 8px; border-radius: 12px; font-size: 12px; background: #e8f5e8; color: #2e7d32;">${task.status}</span></td>
                            <td style="padding: 12px;" class="action-buttons">
                                <button class="action-btn edit" style="background: #2196F3; color: white; border: none; padding: 6px 12px; border-radius: 4px; margin-right: 5px; cursor: pointer;" onclick="adminManager.updateTaskStatus(${task.id})">Edit</button>
                                <button class="action-btn delete" style="background: #f44336; color: white; border: none; padding: 6px 12px; border-radius: 4px; cursor: pointer;" onclick="adminManager.deleteTask(${task.id})">Delete</button>
                            </td>
                        </tr>
                    `).join('')}
                </tbody>
            </table>
        `;
        container.innerHTML = html;
    }

    getPriorityColor(priority) {
        const colors = {
            high: '#ffebee; color: #c62828',
            medium: '#fff3e0; color: #ef6c00',
            low: '#e8f5e8; color: #2e7d32'
        };
        return colors[priority] || colors.medium;
    }

    updateDashboardStats(bookings, tasks) {
        const stats = {
            totalBookings: bookings.length,
            pendingBookings: bookings.filter(b => b.status === 'pending').length,
            totalTasks: tasks.length,
            highPriorityTasks: tasks.filter(t => t.priority === 'high').length
        };

        // Update stat cards with animation
        const updateStat = (id, value) => {
            const element = document.getElementById(id);
            if (element) {
                element.style.transition = 'transform 0.2s ease';
                element.style.transform = 'scale(0.8)';
                element.textContent = value;
                
                setTimeout(() => {
                    element.style.transform = 'scale(1)';
                }, 100);
            }
        };

        updateStat('totalBookings', stats.totalBookings);
        updateStat('pendingBookings', stats.pendingBookings);
        updateStat('totalTasks', stats.totalTasks);
        updateStat('highPriorityTasks', stats.highPriorityTasks);
    }

    async deleteBooking(bookingId) {
        if (!confirm('Are you sure you want to delete this booking? This action cannot be undone.')) {
            return;
        }

        try {
            await api.deleteBooking(bookingId, this.token);
            toast.success('Booking deleted successfully');
            this.loadAdminDashboard(); // Reload data
        } catch (error) {
            if (error.message.includes('401')) {
                toast.error('Session expired. Please log in again.');
                this.handleLogout();
            } else {
                toast.error('Failed to delete booking');
            }
            console.error('Delete booking error:', error);
        }
    }

    async deleteTask(taskId) {
        if (!confirm('Are you sure you want to delete this task? This action cannot be undone.')) {
            return;
        }

        try {
            await api.deleteTask(taskId, this.token);
            toast.success('Task deleted successfully');
            this.loadAdminDashboard(); // Reload data
        } catch (error) {
            if (error.message.includes('401')) {
                toast.error('Session expired. Please log in again.');
                this.handleLogout();
            } else {
                toast.error('Failed to delete task');
            }
            console.error('Delete task error:', error);
        }
    }

    async updateBookingStatus(bookingId) {
        const validStatuses = ['pending', 'confirmed', 'completed', 'cancelled'];
        const newStatus = prompt(`Enter new status (${validStatuses.join('/')}):`, 'confirmed');
        
        if (!newStatus) return;
        
        if (!validStatuses.includes(newStatus.toLowerCase())) {
            toast.error(`Invalid status. Please use one of: ${validStatuses.join(', ')}`);
            return;
        }

        try {
            await api.updateBookingStatus(bookingId, newStatus.toLowerCase(), this.token);
            toast.success('Booking status updated successfully');
            this.loadAdminDashboard(); // Reload data
        } catch (error) {
            if (error.message.includes('401')) {
                toast.error('Session expired. Please log in again.');
                this.handleLogout();
            } else {
                toast.error('Failed to update booking status');
            }
            console.error('Update booking error:', error);
        }
    }

    async updateTaskStatus(taskId) {
        const validStatuses = ['pending', 'in_progress', 'completed', 'cancelled'];
        const newStatus = prompt(`Enter new status (${validStatuses.join('/')}):`, 'in_progress');
        
        if (!newStatus) return;
        
        if (!validStatuses.includes(newStatus.toLowerCase())) {
            toast.error(`Invalid status. Please use one of: ${validStatuses.join(', ')}`);
            return;
        }

        try {
            await api.updateTaskStatus(taskId, newStatus.toLowerCase(), this.token);
            toast.success('Task status updated successfully');
            this.loadAdminDashboard(); // Reload data
        } catch (error) {
            if (error.message.includes('401')) {
                toast.error('Session expired. Please log in again.');
                this.handleLogout();
            } else {
                toast.error('Failed to update task status');
            }
            console.error('Update task error:', error);
        }
    }

    async loadConversationHistory() {
        if (!this.token) {
            this.redirectToLogin();
            return;
        }

        try {
            const response = await api.getConversationHistory(this.token);
            this.displayConversationHistory(response.conversation || []);
        } catch (error) {
            toast.error('Failed to load conversation history');
            console.error('Conversation history error:', error);
        }
    }

    displayConversationHistory(conversations) {
        const container = document.getElementById('conversationContent');
        if (!container) return;

        if (!conversations.length) {
            container.innerHTML = '<div style="text-align: center; padding: 40px; color: #666;">No conversation history found</div>';
            return;
        }

        const html = conversations.map(msg => `
            <div class="conversation-message ${msg.role}" style="margin: 10px 0; padding: 10px; border-radius: 8px; background: ${msg.role === 'human' ? '#e3f2fd' : '#f5f5f5'};">
                <strong>${msg.role === 'human' ? '👤 Guest' : '🏨 Concierge'}:</strong>
                <p style="margin: 5px 0 0 0;">${UIHelpers.escapeHtml(msg.content)}</p>
                <small style="color: #666;">${UIHelpers.formatTime(msg.timestamp)}</small>
            </div>
        `).join('');

        container.innerHTML = html;
    }

    async clearConversation() {
        if (!confirm('Are you sure you want to clear all conversation history? This action cannot be undone.')) {
            return;
        }

        try {
            await api.clearConversation(this.token);
            toast.success('Conversation history cleared');
            
            // Clear conversation display
            const container = document.getElementById('conversationContent');
            if (container) {
                container.innerHTML = '<div style="text-align: center; padding: 40px; color: #666;">Conversation history cleared</div>';
            }
        } catch (error) {
            toast.error('Failed to clear conversation history');
            console.error('Clear conversation error:', error);
        }
    }
}

// ========================================
// Connection Manager
// ========================================

class ConnectionManager {
    constructor() {
        this.isOnline = navigator.onLine;
        this.reconnectAttempts = 0;
        this.setupEventListeners();
        this.startHealthCheck();
    }

    setupEventListeners() {
        window.addEventListener('online', () => {
            this.isOnline = true;
            appState.isConnected = true;
            this.reconnectAttempts = 0;
            toast.success('Connection restored');
            this.updateConnectionStatus();
        });

        window.addEventListener('offline', () => {
            this.isOnline = false;
            appState.isConnected = false;
            toast.warning('Connection lost. Please check your internet.');
            this.updateConnectionStatus();
        });
    }

    async startHealthCheck() {
        setInterval(async () => {
            try {
                await api.checkHealth();
                if (!appState.isConnected) {
                    appState.isConnected = true;
                    this.reconnectAttempts = 0;
                    toast.success('Service reconnected');
                    this.updateConnectionStatus();
                }
            } catch (error) {
                if (appState.isConnected) {
                    appState.isConnected = false;
                    this.reconnectAttempts++;
                    
                    if (this.reconnectAttempts <= APP_CONFIG.MAX_RECONNECT_ATTEMPTS) {
                        toast.warning('Service temporarily unavailable. Retrying...');
                    } else {
                        toast.error('Service unavailable. Please refresh the page.');
                    }
                    
                    this.updateConnectionStatus();
                }
            }
        }, 30000); // Check every 30 seconds
    }

    updateConnectionStatus() {
        const statusElement = document.getElementById('connectionStatus');
        if (statusElement) {
            statusElement.textContent = appState.isConnected ? 'Connected' : 'Disconnected';
            statusElement.style.color = appState.isConnected ? '#4CAF50' : '#f44336';
        }
    }
}

// ========================================
// Global Functions and Event Handlers
// ========================================

// Make admin manager globally available
let adminManager;
let chatManager;
let connectionManager;

// Initialize everything when DOM is loaded
document.addEventListener('DOMContentLoaded', function() {
    try {
        // Initialize managers
        chatManager = new ChatManager();
        adminManager = new AdminManager();
        connectionManager = new ConnectionManager();
        
        // Make managers globally available
        window.chatManager = chatManager;
        window.adminManager = adminManager;
        window.connectionManager = connectionManager;
        
        // Set welcome timestamp
        const welcomeTime = document.getElementById('welcomeTime');
        if (welcomeTime) {
            welcomeTime.textContent = `Concierge • ${UIHelpers.formatTime(new Date())}`;
        }
        
        // Focus message input if available
        const messageInput = document.getElementById('messageInput');
        if (messageInput) {
            messageInput.focus();
        }
        
        // Setup auto-save
        setInterval(() => {
            appState.saveToStorage();
        }, APP_CONFIG.AUTO_SAVE_INTERVAL);
        
        console.log('🏨 Hotel Concierge App initialized successfully');
        
    } catch (error) {
        console.error('Initialization error:', error);
        toast.error('App initialization failed. Please refresh the page.');
    }
});

// Global utility functions
window.sendMessage = function() {
    if (window.chatManager) {
        window.chatManager.sendMessage();
    }
};

window.clearChat = function() {
    if (window.chatManager && confirm('Are you sure you want to clear the chat history?')) {
        window.chatManager.clearChat();
        toast.info('Chat cleared');
    }
};

// Keyboard shortcuts
document.addEventListener('keydown', function(e) {
    // Ctrl/Cmd + Enter to send message
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault();
        if (window.chatManager) {
            window.chatManager.sendMessage();
        }
    }
    
    // Escape to clear input
    if (e.key === 'Escape') {
        const messageInput = document.getElementById('messageInput');
        if (messageInput && messageInput === document.activeElement) {
            messageInput.value = '';
            messageInput.blur();
        }
    }
});

// ========================================
// Error Handling and Recovery
// ========================================

// Global error handler
window.addEventListener('error', function(e) {
    console.error('Global error:', e.error);
    
    // Don't show toast for every error, just log it
    if (e.error && e.error.message && !e.error.message.includes('ResizeObserver')) {
        // Only show user-facing errors
        if (e.error.message.includes('API') || e.error.message.includes('fetch')) {
            toast.error('Something went wrong. Please try again.');
        }
    }
});

// Unhandled promise rejection handler
window.addEventListener('unhandledrejection', function(e) {
    console.error('Unhandled promise rejection:', e.reason);
    
    // Prevent default browser console error
    e.preventDefault();
    
    // Show user-friendly message for network errors
    if (e.reason && e.reason.message && e.reason.message.includes('fetch')) {
        toast.error('Network error. Please check your connection.');
    }
});

// ========================================
// Utility Functions for HTML Integration
// ========================================

// These functions are called directly from HTML onclick handlers

window.refreshDashboard = async function() {
    if (window.adminManager) {
        toast.info('Refreshing dashboard...');
        await window.adminManager.loadAdminDashboard();
    }
};

window.exportData = function() {
    // Simple data export functionality
    const data = {
        timestamp: new Date().toISOString(),
        messageHistory: appState.messageHistory,
        user: appState.currentUser
    };
    
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `hotel_chat_export_${new Date().toISOString().split('T')[0]}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    
    toast.success('Chat history exported');
};

window.toggleTheme = function() {
    const body = document.body;
    const isDark = body.classList.contains('dark-theme');
    
    if (isDark) {
        body.classList.remove('dark-theme');
        appState.setStoredItem('theme', 'light');
        toast.info('Switched to light theme');
    } else {
        body.classList.add('dark-theme');
        appState.setStoredItem('theme', 'dark');
        toast.info('Switched to dark theme');
    }
};

// Load saved theme
window.addEventListener('DOMContentLoaded', function() {
    const savedTheme = appState.getStoredItem('theme');
    if (savedTheme === 'dark') {
        document.body.classList.add('dark-theme');
    }
});

// ========================================
// Performance Monitoring
// ========================================

class PerformanceMonitor {
    constructor() {
        this.metrics = {
            messagesSent: 0,
            errorsEncountered: 0,
            averageResponseTime: 0,
            lastActivity: new Date()
        };
    }

    recordMessage() {
        this.metrics.messagesSent++;
        this.metrics.lastActivity = new Date();
    }

    recordError() {
        this.metrics.errorsEncountered++;
    }

    recordResponseTime(time) {
        const count = this.metrics.messagesSent;
        this.metrics.averageResponseTime = 
            (this.metrics.averageResponseTime * (count - 1) + time) / count;
    }

    getMetrics() {
        return { ...this.metrics };
    }
}

// Initialize performance monitor
const performanceMonitor = new PerformanceMonitor();
window.performanceMonitor = performanceMonitor;

// ========================================
// Auto-update and Refresh Logic
// ========================================

// Auto-refresh data periodically for admin dashboard
setInterval(() => {
    if (window.location.pathname.includes('/admin') && window.adminManager && window.adminManager.token) {
        // Silently refresh data every 2 minutes
        window.adminManager.loadAdminDashboard().catch(error => {
            console.warn('Auto-refresh failed:', error);
        });
    }
}, 120000); // 2 minutes

// ========================================
// Service Worker Registration (Optional)
// ========================================

// Register service worker for offline functionality
if ('serviceWorker' in navigator) {
    window.addEventListener('load', function() {
        navigator.serviceWorker.register('/static/js/sw.js')
            .then(function(registration) {
                console.log('ServiceWorker registration successful');
            })
            .catch(function(err) {
                console.log('ServiceWorker registration failed');
            });
    });
}

// ========================================
// Final Initialization and Cleanup
// ========================================

// Cleanup function for page unload
window.addEventListener('beforeunload', function() {
    // Save any pending data
    appState.saveToStorage();
    
    // Clear any active timers
    // (Most timers are already cleared by their respective managers)
});

// Initialize mobile-specific features
if (/Mobi|Android/i.test(navigator.userAgent)) {
    document.body.classList.add('mobile-device');
    
    // Adjust viewport for mobile
    const viewport = document.querySelector('meta[name="viewport"]');
    if (viewport) {
        viewport.setAttribute('content', 'width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no');
    }
}

console.log('🏨 Hotel Concierge JavaScript loaded successfully');
console.log('📱 Device type:', /Mobi|Android/i.test(navigator.userAgent) ? 'Mobile' : 'Desktop');
console.log('🌐 API Base URL:', APP_CONFIG.API_BASE_URL);