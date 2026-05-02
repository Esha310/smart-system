// Premium Authentication Dashboard JavaScript

const API_BASE = 'http://localhost:3000/api';

// Check authentication - allow demo mode
const authUser = JSON.parse(sessionStorage.getItem('authUser')) || { user_name: 'Rahul Sharma', role_name: 'Administrator' };

// Initialize
document.addEventListener('DOMContentLoaded', initDashboard);

function initDashboard() {
  // Set profile info
  const initials = authUser.user_name.split(' ').map(n => n[0]).join('');
  document.querySelector('.profile-avatar').textContent = initials;
  document.querySelector('.profile-btn span').innerHTML = `${authUser.user_name} <small>${authUser.role_name}</small>`;
  
  // Profile dropdown toggle
  document.getElementById('profileBtn').onclick = (e) => {
    e.stopPropagation();
    document.getElementById('profileMenu').classList.toggle('active');
  };
  
  document.addEventListener('click', () => {
    document.getElementById('profileMenu').classList.remove('active');
  });

  // Logout
  document.getElementById('logoutBtn').onclick = () => {
    sessionStorage.removeItem('authUser');
    window.location.href = 'index.html';
  };

  // Navigation - sidebar
  document.querySelectorAll('.sidebar a[data-view]').forEach(link => {
    link.onclick = (e) => {
      e.preventDefault();
      const targetView = link.dataset.view;
      
      document.querySelectorAll('.sidebar a').forEach(l => l.classList.remove('active'));
      link.classList.add('active');
      
      document.getElementById('pageTitle').textContent = link.textContent.trim();
      document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
      document.getElementById(targetView).classList.add('active');
      
      switch(targetView) {
        case 'overview': loadStats(); loadActivity(); break;
        case 'users': loadUsers(); setupUserManagement(); break;
        case 'login-attempts': loadLoginAttempts(); break;
        case 'alerts': loadAlerts(); break;
        case 'notifications': loadNotifications(); break;
      }
    };
  });

  // Load initial data
  loadStats();
  loadActivity();
  loadUsers();
  loadNotifications();
  
  // Auto-refresh stats every 30s
  setInterval(() => {
    if (document.getElementById('overview').classList.contains('active')) {
      loadStats();
    }
  }, 30000);
}

// API Helper
async function apiCall(endpoint, options = {}) {
  try {
    const res = await fetch(`${API_BASE}${endpoint}`, {
      headers: { 'Content-Type': 'application/json' },
      ...options
    });
    if (!res.ok) throw new Error(await res.text());
    return res.json();
  } catch (err) {
    console.error('API Error:', err);
    throw err;
  }
}

// Toast notifications
function showToast(message, type = 'info') {
  const container = document.getElementById('toastContainer');
  const toast = document.createElement('div');
  toast.className = `toast ${type}`;
  toast.innerHTML = `
    <i class="fas fa-${type === 'success' ? 'check-circle' : type === 'error' ? 'times-circle' : 'info-circle'} toast-icon"></i>
    <span class="toast-message">${message}</span>
    <button class="toast-close">&times;</button>
  `;
  container.appendChild(toast);
  setTimeout(() => toast.remove(), 5000);
  toast.querySelector('.toast-close').onclick = () => toast.remove();
}

// Load Dashboard Stats
async function loadStats() {
  try {
    const stats = await apiCall('/dashboard');
    document.getElementById('totalUsers').textContent = stats.totalUsers || 0;
    document.getElementById('totalAlerts').textContent = stats.totalAlerts || 0;
    document.getElementById('failedLogins').textContent = stats.failedLogins || 0;
    document.getElementById('successfulLogins').textContent = stats.successfulLogins || 0;
    document.getElementById('totalNotifications').textContent = stats.totalNotifications || 0;
    document.getElementById('highRiskAlerts').textContent = stats.highRiskAlerts || 0;
  } catch (err) {
    showToast('Failed to load stats: ' + err.message, 'error');
  }
}

// Load Recent Activity
async function loadActivity() {
  try {
    const activity = await apiCall('/activity-timeline');
    const container = document.getElementById('activityList');
    
    if (!activity || activity.length === 0) {
      container.innerHTML = '<p style="text-align:center;color:var(--text-muted);padding:20px;">No recent activity</p>';
      return;
    }
    
    container.innerHTML = activity.slice(0, 10).map(item => {
      const iconClass = item.type === 'login' ? (item.result === 'Success' ? 'activity-login success' : 'activity-login fail') : 
                       item.type === 'alert' ? 'activity-alert' : 'activity-notification';
      const icon = item.type === 'login' ? (item.result === 'Success' ? 'fa-sign-in' : 'fa-times') :
                   item.type === 'alert' ? 'fa-exclamation' : 'fa-bell';
      return `
        <div class="activity-item">
          <div class="activity-icon ${iconClass}"><i class="fas ${icon}"></i></div>
          <div class="activity-content">
            <div><strong>${item.user_name || 'System'}</strong> - ${item.result || item.type}</div>
            <div class="activity-time">${formatDate(item.time)} from ${item.location || 'Unknown'}</div>
          </div>
        </div>
      `;
    }).join('');
  } catch (err) {
    console.error('Activity error:', err);
  }
}

// Load Users
async function loadUsers() {
  try {
    const users = await apiCall('/users');
    const tbody = document.getElementById('usersTableBody');
    window.allUsers = users; // Store for search
    
    renderUsers(users);
  } catch (err) {
    showToast('Failed to load users: ' + err.message, 'error');
    document.getElementById('usersTableBody').innerHTML = '<tr><td colspan="6" style="text-align:center;padding:40px;color:var(--danger);">Error loading users</td></tr>';
  }
}

function renderUsers(users) {
  const tbody = document.getElementById('usersTableBody');
  
  if (!users || users.length === 0) {
    tbody.innerHTML = '<tr><td colspan="6" style="text-align:center;padding:40px;color:var(--text-muted);">No users found</td></tr>';
    return;
  }
  
  tbody.innerHTML = users.map(user => `
    <tr>
      <td>${user.user_id}</td>
      <td>${user.user_name}</td>
      <td>${user.user_email}</td>
      <td>${user.login_username}</td>
      <td><span class="badge ${user.role_name === 'Administrator' ? 'badge-success' : user.role_name === 'Security Officer' ? 'badge-warning' : 'badge-secondary'}">${user.role_name || 'Normal User'}</span></td>
      <td>
        <div class="action-buttons">
          <button class="btn-action btn-edit" onclick="editUser(${user.user_id})" title="Edit"><i class="fas fa-edit"></i></button>
          <button class="btn-action btn-delete" onclick="deleteUser(${user.user_id})" title="Delete"><i class="fas fa-trash"></i></button>
        </div>
      </td>
    </tr>
  `).join('');
}

// User Search
document.getElementById('userSearch')?.addEventListener('input', (e) => {
  const query = e.target.value.toLowerCase();
  const filtered = window.allUsers?.filter(u => 
    u.user_name.toLowerCase().includes(query) || 
    u.user_email.toLowerCase().includes(query) ||
    u.login_username.toLowerCase().includes(query)
  );
  renderUsers(filtered || []);
});

// User Management
function setupUserManagement() {
  document.getElementById('addUserBtn').onclick = () => {
    document.getElementById('addUserModal').classList.add('active');
  };
  
  document.querySelectorAll('.modal-close').forEach(btn => {
    btn.onclick = () => btn.closest('.modal-overlay').classList.remove('active');
  });
  
  document.getElementById('addUserForm').onsubmit = async (e) => {
    e.preventDefault();
    const formData = new FormData(e.target);
    const userData = Object.fromEntries(formData);
    
    try {
      await apiCall('/users', { method: 'POST', body: JSON.stringify(userData) });
      showToast('User created successfully!', 'success');
      document.getElementById('addUserModal').classList.remove('active');
      e.target.reset();
      loadUsers();
    } catch (err) {
      showToast('Error: ' + err.message, 'error');
    }
  };
  
  // Load roles
  apiCall('/roles').then(roles => {
    const select = document.querySelector('#addUserForm select[name="role_id"]');
    if (select) {
      select.innerHTML = '<option value="">Select Role</option>' + 
        roles.map(r => `<option value="${r.role_id}">${r.role_name}</option>`).join('');
    }
  }).catch(err => console.error('Failed to load roles:', err));
}

// Delete User
let currentDeleteId = null;
window.deleteUser = (userId) => {
  currentDeleteId = userId;
  document.getElementById('confirmModal').classList.add('active');
};

document.getElementById('confirmCancel2')?.addEventListener('click', () => {
  document.getElementById('confirmModal').classList.remove('active');
});

document.getElementById('confirmDelete')?.addEventListener('click', async () => {
  try {
    await apiCall(`/users/${currentDeleteId}`, { method: 'DELETE' });
    showToast('User deleted successfully!', 'success');
    document.getElementById('confirmModal').classList.remove('active');
    loadUsers();
  } catch (err) {
    showToast('Delete failed: ' + err.message, 'error');
  }
});

// Edit User (placeholder)
window.editUser = (userId) => {
  showToast('Edit feature coming soon!', 'info');
};

// Load Login Attempts
async function loadLoginAttempts() {
  try {
    const attempts = await apiCall('/login-attempts');
    const tbody = document.getElementById('attemptsTableBody');
    
    tbody.innerHTML = attempts.map(attempt => `
      <tr>
        <td>${attempt.attempt_id}</td>
        <td>${attempt.user_name || 'Unknown'}</td>
        <td>${formatDate(attempt.attempt_time)}</td>
        <td>${attempt.location}</td>
        <td>${attempt.ip_address}</td>
        <td><span class="badge ${attempt.attempt_result === 'Success' ? 'badge-success' : 'badge-danger'}">${attempt.attempt_result}</span></td>
      </tr>
    `).join('') || '<tr><td colspan="6" style="text-align:center;padding:40px;color:var(--text-muted);">No login attempts</td></tr>';
  } catch (err) {
    showToast('Failed to load login attempts', 'error');
  }
}

// Load Alerts
async function loadAlerts() {
  try {
    const alerts = await apiCall('/alerts');
    const tbody = document.getElementById('alertsTableBody');
    
    tbody.innerHTML = alerts.map(alert => {
      const riskClass = alert.risk_score >= 85 ? 'high' : alert.risk_score >= 60 ? 'medium' : 'low';
      return `
        <tr>
          <td>${alert.alert_id}</td>
          <td>${alert.anomaly_type}</td>
          <td>
            <div class="risk-bar">
              <div class="risk-fill ${riskClass}" style="width: ${alert.risk_score}%"></div>
            </div>
            ${alert.risk_score}
          </td>
          <td>${alert.location}</td>
          <td>${formatDate(alert.attempt_time)}</td>
        </tr>
      `;
    }).join('') || '<tr><td colspan="5" style="text-align:center;padding:40px;color:var(--text-muted);">No alerts</td></tr>';
  } catch (err) {
    showToast('Failed to load alerts', 'error');
  }
}

// Load Notifications
async function loadNotifications() {
  try {
    const notifications = await apiCall('/notifications');
    const tbody = document.getElementById('notificationsTableBody');
    
    // Update badge
    const badge = document.getElementById('notificationBadge');
    if (badge) badge.textContent = notifications?.length || 0;
    
    tbody.innerHTML = notifications?.map(n => `
      <tr>
        <td>${n.notification_id}</td>
        <td>${n.anomaly_type}</td>
        <td>${n.user_name}</td>
        <td>${formatDate(n.notification_time)}</td>
      </tr>
    `).join('') || '<tr><td colspan="4" style="text-align:center;padding:40px;color:var(--text-muted);">No notifications</td></tr>';
  } catch (err) {
    console.error('Notifications error:', err);
  }
}

// Utility Functions
function formatDate(dt) {
  if (!dt) return '-';
  const date = new Date(dt);
  return date.toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

// Close modals on outside click
document.querySelectorAll('.modal-overlay').forEach(overlay => {
  overlay.onclick = (e) => {
    if (e.target === overlay) overlay.classList.remove('active');
  };
});
