const express = require('express');
const router = express.Router();
const cookieController = require('../controllers/cookieController');
const { authMiddleware, optionalAuthMiddleware } = require('../middleware/authMiddleware');
const { requireRole } = require('../middleware/roleMiddleware');
const pool = require('../config/database');

const ALLOWED_ROLES = ['SYSTEM_ADMIN', 'TENANT_ADMIN', 'RISK_MANAGER', 'AUDITOR', 'POLICY_MGR', 'SEC_OFFICER'];

// Public / Banner Consent Recording Endpoint (Optional auth; uses JWT tenant when logged in)
router.post('/consent', optionalAuthMiddleware, async (req, res, next) => {
  try {
    if (!req.user) {
      const rawTenant = req.headers['x-tenant-id'];
      const tenantId = rawTenant !== undefined ? Number(rawTenant) : 1;
      if (!Number.isInteger(tenantId) || tenantId <= 0) {
        return res.status(400).json({ error: 'Invalid tenant identifier' });
      }
      const [rows] = await pool.query(
        `SELECT id FROM tenants WHERE id = ? AND status = 'ACTIVE' AND deleted_at IS NULL`,
        [tenantId]
      );
      if (rows.length === 0) {
        return res.status(404).json({ error: 'Active tenant not found' });
      }
      req.user = { tenantId };
    }
    return next();
  } catch (err) {
    console.error('Cookie consent tenant resolution error:', err);
    return res.status(500).json({ error: 'Internal server error' });
  }
}, cookieController.recordCookieConsent);

// Protected Admin & Inventory Endpoints
router.use(authMiddleware);

router.get('/inventory', requireRole(...ALLOWED_ROLES), cookieController.listCookies);
router.post('/inventory', requireRole('SYSTEM_ADMIN', 'TENANT_ADMIN', 'POLICY_MGR'), cookieController.addCookie);
router.get('/analytics', requireRole(...ALLOWED_ROLES), cookieController.getCookieAnalytics);

module.exports = router;
