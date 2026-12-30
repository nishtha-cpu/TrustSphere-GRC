const pool = require('../config/database');

async function createNotification(
  {
    tenant_id,
    user_id,
    title,
    message,
    module = 'COMPLIANCE',
    entity_type = null,
    entity_id = null,
  },
  connection = pool
) {
  if (!tenant_id || !user_id || !title || !message) return null;
  try {
    const [result] = await connection.query(
      `INSERT INTO user_notifications
       (tenant_id, user_id, title, message, module, entity_type, entity_id)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [tenant_id, user_id, title, message, module, entity_type, entity_id]
    );
    return result.insertId;
  } catch (err) {
    // Non-fatal if table is absent in legacy mocked unit tests
    if (err.code === 'ER_NO_SUCH_TABLE') return null;
    throw err;
  }
}

async function getUserNotifications(tenantId, userId, limit = 20) {
  const [rows] = await pool.query(
    `SELECT id, tenant_id, user_id, title, message, module, entity_type, entity_id, is_read, created_at
     FROM user_notifications
     WHERE tenant_id = ? AND user_id = ?
     ORDER BY is_read ASC, id DESC
     LIMIT ?`,
    [tenantId, userId, Number(limit) || 20]
  );
  return rows;
}

async function markNotificationRead(tenantId, userId, notificationId) {
  const [res] = await pool.query(
    `UPDATE user_notifications
     SET is_read = 1
     WHERE id = ? AND tenant_id = ? AND user_id = ?`,
    [notificationId, tenantId, userId]
  );
  return res.affectedRows > 0;
}

async function markAllNotificationsRead(tenantId, userId) {
  await pool.query(
    `UPDATE user_notifications SET is_read = 1 WHERE tenant_id = ? AND user_id = ? AND is_read = 0`,
    [tenantId, userId]
  );
}

module.exports = {
  createNotification,
  getUserNotifications,
  markNotificationRead,
  markAllNotificationsRead,
};
