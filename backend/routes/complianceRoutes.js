const express = require('express');
const router = express.Router();
const controller = require('../controllers/complianceAutomationController');
const { authMiddleware } = require('../middleware/authMiddleware');
const { requireRole } = require('../middleware/roleMiddleware');
const { createUploadMiddleware } = require('../utils/fileStorage');

router.use(authMiddleware);

const READ_ROLES = ['SYSTEM_ADMIN', 'TENANT_ADMIN', 'POLICY_MGR', 'RISK_MANAGER', 'SEC_OFFICER', 'AUDITOR'];
const WRITE_ROLES = ['SYSTEM_ADMIN', 'TENANT_ADMIN', 'POLICY_MGR', 'RISK_MANAGER', 'SEC_OFFICER'];

const uploadEvidenceFile = createUploadMiddleware('file');

// Overview & Reporting
router.get('/overview', requireRole(...READ_ROLES), controller.getOverview);
router.get('/reports/export', requireRole(...READ_ROLES), controller.exportReport);
router.get('/history', requireRole(...READ_ROLES), controller.getHistory);

// Notifications (any authenticated user reads their own tenant-scoped notifications)
router.get('/notifications', controller.listNotifications);
router.post('/notifications/read-all', controller.markAllNotificationsRead);
router.post('/notifications/:id/read', controller.markNotificationRead);

// Controls & Automation
router.get('/controls', requireRole(...READ_ROLES), controller.listControls);
router.post('/controls', requireRole(...WRITE_ROLES), controller.createControl);
router.post('/controls/evaluate', requireRole(...WRITE_ROLES), controller.evaluateControls);
router.post('/controls/seed-dpdp', requireRole(...WRITE_ROLES), controller.seedDpdpControls);
router.put('/controls/:id', requireRole(...WRITE_ROLES), controller.updateControl);
router.delete('/controls/:id', requireRole(...WRITE_ROLES), controller.deleteControl);
router.post('/controls/:id/evaluate', requireRole(...WRITE_ROLES), controller.evaluateControls);
router.get('/controls/:id/evidence', requireRole(...READ_ROLES), controller.getControlMappings);
router.post('/controls/:id/evidence', requireRole(...WRITE_ROLES), controller.mapEvidence);
router.delete('/controls/:id/evidence/:evidenceId', requireRole(...WRITE_ROLES), controller.unmapEvidence);

// Evidence Vault
router.get('/evidence', requireRole(...READ_ROLES), controller.listEvidence);
router.post('/evidence', requireRole(...WRITE_ROLES), uploadEvidenceFile, controller.uploadEvidence);
router.put('/evidence/:id', requireRole(...WRITE_ROLES), controller.updateEvidence);
router.get('/evidence/:id/download', requireRole(...READ_ROLES), controller.downloadEvidence);
router.delete('/evidence/:id', requireRole(...WRITE_ROLES), controller.deleteEvidence);

// Compliance Tasks
router.get('/tasks', requireRole(...READ_ROLES), controller.listTasks);
router.post('/tasks', requireRole(...WRITE_ROLES), controller.createTask);
router.put('/tasks/:id', requireRole(...WRITE_ROLES), controller.updateTask);
router.delete('/tasks/:id', requireRole(...WRITE_ROLES), controller.deleteTask);

module.exports = router;
