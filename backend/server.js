const express = require('express');
const cors = require('cors');
const path = require('path');
const db = require('./db');
require('dotenv').config();

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json());

// Serve static frontend files
app.use(express.static(path.join(__dirname, '../frontend')));

// Serve landing page at root
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, '../frontend/landing.html'));
});

// Health check
app.get('/api/health', (req, res) => {
  res.json({ status: 'OK', message: 'Server is running', timestamp: new Date().toISOString() });
});

// POST /api/auth/login - Authenticate user
app.post('/api/auth/login', async (req, res) => {
  try {
    const { username, password } = req.body;
    if (!username || !password) {
      return res.status(400).json({ error: 'Username and password are required' });
    }

    const [rows] = await db.execute(
      'SELECT user_id, user_name, user_email, login_username FROM User WHERE login_username = ? AND login_password = ?',
      [username, password]
    );

    if (rows.length === 0) {
      return res.status(401).json({ error: 'Invalid username or password' });
    }

    const user = rows[0];
    const [roleRows] = await db.execute(
      'SELECT r.role_name FROM User_Role_5NF ur JOIN Role r ON ur.role_id = r.role_id WHERE ur.user_id = ?',
      [user.user_id]
    );
    user.role_name = roleRows.length > 0 ? roleRows[0].role_name : 'Normal User';

    res.json({ success: true, user });
  } catch (err) {
    console.error('Login error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /api/dashboard - Summary stats
app.get('/api/dashboard', async (req, res) => {
  try {
    const [[userCount]] = await db.execute('SELECT COUNT(*) AS count FROM User');
    const [[alertCount]] = await db.execute('SELECT COUNT(*) AS count FROM Alert');
    const [[failedLoginCount]] = await db.execute("SELECT COUNT(*) AS count FROM login_attempt WHERE attempt_result = 'Fail'");
    const [[successLoginCount]] = await db.execute("SELECT COUNT(*) AS count FROM login_attempt WHERE attempt_result = 'Success'");
    const [[notificationCount]] = await db.execute('SELECT COUNT(*) AS count FROM Notification');
    const [[highRiskCount]] = await db.execute('SELECT COUNT(*) AS count FROM Alert WHERE risk_score >= 85');

    res.json({
      totalUsers: userCount.count,
      totalAlerts: alertCount.count,
      failedLogins: failedLoginCount.count,
      successfulLogins: successLoginCount.count,
      totalNotifications: notificationCount.count,
      highRiskAlerts: highRiskCount.count
    });
  } catch (err) {
    console.error('Dashboard error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /api/security-score - Calculate system security score
app.get('/api/security-score', async (req, res) => {
  try {
    const [[totalAttempts]] = await db.execute('SELECT COUNT(*) AS count FROM login_attempt');
    const [[failedAttempts]] = await db.execute("SELECT COUNT(*) AS count FROM login_attempt WHERE attempt_result = 'Fail'");
    const [[highRiskAlerts]] = await db.execute('SELECT COUNT(*) AS count FROM Alert WHERE risk_score >= 85');
    const [[totalAlerts]] = await db.execute('SELECT COUNT(*) AS count FROM Alert');

    const failRate = totalAttempts.count > 0 ? (failedAttempts.count / totalAttempts.count) * 100 : 0;
    const alertSeverity = totalAlerts.count > 0 ? (highRiskAlerts.count / totalAlerts.count) * 100 : 0;

    const authStrength = Math.max(0, 100 - failRate * 0.5);
    const anomalyDetection = Math.max(0, 100 - alertSeverity);
    const accessControl = 90;
    const overall = Math.round((authStrength + anomalyDetection + accessControl) / 3);

    res.json({
      overall,
      authStrength: Math.round(authStrength),
      anomalyDetection: Math.round(anomalyDetection),
      accessControl,
      status: overall >= 80 ? 'Secure' : overall >= 60 ? 'Moderate' : 'At Risk'
    });
  } catch (err) {
    console.error('Security score error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /api/risk-distribution - Risk score distribution
app.get('/api/risk-distribution', async (req, res) => {
  try {
    const [rows] = await db.execute(`
      SELECT 
        CASE 
          WHEN risk_score >= 85 THEN 'Critical'
          WHEN risk_score >= 60 THEN 'High'
          WHEN risk_score >= 40 THEN 'Medium'
          ELSE 'Low'
        END as category,
        COUNT(*) as count
      FROM Alert
      GROUP BY category
      ORDER BY MIN(risk_score) DESC
    `);
    res.json(rows);
  } catch (err) {
    console.error('Risk distribution error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /api/activity-timeline - Recent activity feed
app.get('/api/activity-timeline', async (req, res) => {
  try {
    const [logins] = await db.execute(`
      SELECT la.attempt_id as id, 'login' as type, la.attempt_result as result,
        la.attempt_time as time, u.user_name, la.ip_address, la.location
      FROM login_attempt la
      LEFT JOIN User u ON la.user_id = u.user_id
      ORDER BY la.attempt_time DESC
      LIMIT 10
    `);
    const [alerts] = await db.execute(`
      SELECT a.alert_id as id, 'alert' as type, a.anomaly_type as result,
        la.attempt_time as time, u.user_name, la.ip_address, la.location
      FROM Alert a
      LEFT JOIN login_attempt la ON a.attempt_id = la.attempt_id
      LEFT JOIN User u ON la.user_id = u.user_id
      ORDER BY la.attempt_time DESC
      LIMIT 5
    `);
    const [notifications] = await db.execute(`
      SELECT n.notification_id as id, 'notification' as type, a.anomaly_type as result,
        n.notification_time as time, u.user_name, '' as ip_address, '' as location
      FROM Notification n
      LEFT JOIN Alert a ON n.alert_id = a.alert_id
      LEFT JOIN User u ON n.user_id = u.user_id
      ORDER BY n.notification_time DESC
      LIMIT 5
    `);

    const combined = [...logins, ...alerts, ...notifications]
      .sort((a, b) => new Date(b.time) - new Date(a.time))
      .slice(0, 15);

    res.json(combined);
  } catch (err) {
    console.error('Activity timeline error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /api/location-stats - Geo-location data
app.get('/api/location-stats', async (req, res) => {
  try {
    const [rows] = await db.execute(`
      SELECT location, COUNT(*) as count,
        SUM(CASE WHEN attempt_result = 'Success' THEN 1 ELSE 0 END) as success,
        SUM(CASE WHEN attempt_result = 'Fail' THEN 1 ELSE 0 END) as failed
      FROM login_attempt
      WHERE location IS NOT NULL AND location != ''
      GROUP BY location
      ORDER BY count DESC
    `);
    res.json(rows);
  } catch (err) {
    console.error('Location stats error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /api/anomaly-types - Anomaly type breakdown
app.get('/api/anomaly-types', async (req, res) => {
  try {
    const [rows] = await db.execute(`
      SELECT anomaly_type, COUNT(*) as count, AVG(risk_score) as avg_risk
      FROM Alert
      WHERE anomaly_type IS NOT NULL
      GROUP BY anomaly_type
      ORDER BY count DESC
    `);
    res.json(rows);
  } catch (err) {
    console.error('Anomaly types error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /api/system-health - System health metrics
app.get('/api/system-health', async (req, res) => {
  try {
    const [[userCount]] = await db.execute('SELECT COUNT(*) as count FROM User');
    const [[tableCount]] = await db.execute(`
      SELECT COUNT(*) as count FROM information_schema.tables 
      WHERE table_schema = 'Authentication_System'
    `);
    const [[dbSize]] = await db.execute(`
      SELECT ROUND(SUM(data_length + index_length) / 1024 / 1024, 2) as size_mb
      FROM information_schema.tables
      WHERE table_schema = 'Authentication_System'
    `);

    res.json({
      database: {
        status: 'Connected',
        tables: tableCount.count,
        size: `${dbSize.size_mb || 0} MB`,
        users: userCount.count
      },
      api: {
        status: 'Operational',
        uptime: process.uptime(),
        version: '1.0.0'
      },
      performance: {
        memory: Math.round(process.memoryUsage().heapUsed / 1024 / 1024),
        cpu: 'Low',
        responseTime: '< 50ms'
      }
    });
  } catch (err) {
    console.error('System health error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /api/audit-trail - Complete audit log
app.get('/api/audit-trail', async (req, res) => {
  try {
    const [logins] = await db.execute(`
      SELECT la.attempt_id as id, 'login' as event_type,
        CONCAT(u.user_name, ' - ', la.attempt_result, ' login from ', la.location) as description,
        la.attempt_time as timestamp, la.ip_address
      FROM login_attempt la
      LEFT JOIN User u ON la.user_id = u.user_id
      ORDER BY la.attempt_time DESC
      LIMIT 20
    `);
    const [alerts] = await db.execute(`
      SELECT a.alert_id as id, 'alert' as event_type,
        CONCAT(a.anomaly_type, ' (Risk: ', a.risk_score, ')') as description,
        la.attempt_time as timestamp, la.ip_address
      FROM Alert a
      LEFT JOIN login_attempt la ON a.attempt_id = la.attempt_id
      ORDER BY la.attempt_time DESC
      LIMIT 10
    `);
    const [notifications] = await db.execute(`
      SELECT n.notification_id as id, 'notification' as event_type,
        CONCAT('Alert sent to ', u.user_name) as description,
        n.notification_time as timestamp, '' as ip_address
      FROM Notification n
      LEFT JOIN User u ON n.user_id = u.user_id
      ORDER BY n.notification_time DESC
      LIMIT 10
    `);

    const combined = [...logins, ...alerts, ...notifications]
      .sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));

    res.json(combined);
  } catch (err) {
    console.error('Audit trail error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /api/permission-matrix - Role-Permission matrix
app.get('/api/permission-matrix', async (req, res) => {
  try {
    const [roles] = await db.execute('SELECT role_id, role_name FROM Role ORDER BY role_id');
    const [permissions] = await db.execute('SELECT permission_id, permission_name FROM Permission ORDER BY permission_id');
    const [rolePermissions] = await db.execute('SELECT role_id, permission_id FROM Role_Permission_5NF');

    const matrix = permissions.map(p => ({
      permission: p.permission_name,
      roles: roles.map(r => ({
        role: r.role_name,
        hasAccess: rolePermissions.some(rp => rp.role_id === r.role_id && rp.permission_id === p.permission_id)
      }))
    }));

    res.json({ roles: roles.map(r => r.role_name), matrix });
  } catch (err) {
    console.error('Permission matrix error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /api/users - List users with roles
app.get('/api/users', async (req, res) => {
  try {
    const [rows] = await db.execute(`
      SELECT u.user_id, u.user_name, u.user_email, u.user_mobile, u.login_username, r.role_name, r.role_id
      FROM User u
      LEFT JOIN User_Role_5NF ur ON u.user_id = ur.user_id
      LEFT JOIN Role r ON ur.role_id = r.role_id
      ORDER BY u.user_id
    `);
    res.json(rows);
  } catch (err) {
    console.error('Users error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// POST /api/users - Create a new user
app.post('/api/users', async (req, res) => {
  try {
    const { user_name, user_email, user_mobile, login_username, login_password, role_id } = req.body;

    if (!user_name || !user_email || !login_username || !login_password) {
      return res.status(400).json({ error: 'Name, email, username, and password are required' });
    }

    // Get next user_id
    const [[maxId]] = await db.execute('SELECT MAX(user_id) as max_id FROM User');
    const newUserId = (maxId.max_id || 0) + 1;

    // Insert user
    await db.execute(
      'INSERT INTO User (user_id, user_name, user_email, user_mobile, login_username, login_password) VALUES (?, ?, ?, ?, ?, ?)',
      [newUserId, user_name, user_email, user_mobile || '', login_username, login_password]
    );

    // Insert role mapping
    const assignedRoleId = role_id || 3;
    await db.execute(
      'INSERT INTO User_Role_5NF (user_id, role_id) VALUES (?, ?)',
      [newUserId, assignedRoleId]
    );

    res.json({ success: true, user_id: newUserId, message: 'User created successfully' });
  } catch (err) {
    console.error('Create user error:', err);
    if (err.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({ error: 'Username or email already exists' });
    }
    res.status(500).json({ error: 'Internal server error' });
  }
});

// DELETE /api/users/:id - Delete a user
app.delete('/api/users/:id', async (req, res) => {
  try {
    const userId = req.params.id;

    // Delete role mapping first (FK constraint)
    await db.execute('DELETE FROM User_Role_5NF WHERE user_id = ?', [userId]);

    // Delete user
    const [result] = await db.execute('DELETE FROM User WHERE user_id = ?', [userId]);

    if (result.affectedRows === 0) {
      return res.status(404).json({ error: 'User not found' });
    }

    res.json({ success: true, message: 'User deleted successfully' });
  } catch (err) {
    console.error('Delete user error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /api/login-attempts - View all login attempts
app.get('/api/login-attempts', async (req, res) => {
  try {
    const [rows] = await db.execute(`
      SELECT la.attempt_id, la.attempt_time, la.ip_address, la.location, la.attempt_result, u.user_name
      FROM login_attempt la
      LEFT JOIN User u ON la.user_id = u.user_id
      ORDER BY la.attempt_time DESC
    `);
    res.json(rows);
  } catch (err) {
    console.error('Login attempts error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /api/alerts - View security alerts
app.get('/api/alerts', async (req, res) => {
  try {
    const [rows] = await db.execute(`
      SELECT a.alert_id, a.risk_score, a.anomaly_type, la.attempt_time, la.ip_address, la.location, u.user_name
      FROM Alert a
      LEFT JOIN login_attempt la ON a.attempt_id = la.attempt_id
      LEFT JOIN User u ON la.user_id = u.user_id
      ORDER BY a.risk_score DESC
    `);
    res.json(rows);
  } catch (err) {
    console.error('Alerts error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /api/notifications - View notifications
app.get('/api/notifications', async (req, res) => {
  try {
    const [rows] = await db.execute(`
      SELECT n.notification_id, n.notification_time, a.anomaly_type, a.risk_score, u.user_name
      FROM Notification n
      LEFT JOIN Alert a ON n.alert_id = a.alert_id
      LEFT JOIN User u ON n.user_id = u.user_id
      ORDER BY n.notification_time DESC
    `);
    res.json(rows);
  } catch (err) {
    console.error('Notifications error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /api/roles - List roles
app.get('/api/roles', async (req, res) => {
  try {
    const [rows] = await db.execute('SELECT * FROM Role ORDER BY role_id');
    res.json(rows);
  } catch (err) {
    console.error('Roles error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

app.listen(PORT, () => {
  console.log(`Smart Authentication System backend running on http://localhost:${PORT}`);
});
