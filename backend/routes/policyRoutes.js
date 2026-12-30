const express = require('express');
const router = express.Router();
const policyController = require('../controllers/policyController');
const { authMiddleware } = require('../middleware/authMiddleware');
const { requireRole } = require('../middleware/roleMiddleware');
const { createUploadMiddleware } = require('../utils/fileStorage');

router.use(authMiddleware);

const READ_ROLES = ['POLICY_MGR', 'RISK_MANAGER', 'AUDITOR', 'SEC_OFFICER', 'TENANT_ADMIN', 'SYSTEM_ADMIN'];
const WRITE_ROLES = ['POLICY_MGR', 'TENANT_ADMIN', 'SYSTEM_ADMIN'];
const REVIEW_ROLES = ['POLICY_MGR', 'RISK_MANAGER', 'SEC_OFFICER', 'TENANT_ADMIN', 'SYSTEM_ADMIN'];
const APPROVE_REJECT_ROLES = ['POLICY_MGR', 'SEC_OFFICER', 'TENANT_ADMIN', 'SYSTEM_ADMIN'];

const uploadPolicyFile = createUploadMiddleware('file');

// Dashboard summary MUST come before /:id
router.get('/dashboard/summary', requireRole(...READ_ROLES), policyController.getPolicyDashboard);

// Policy CRUD Routes (mounted at /api/policies)
router.post('/', requireRole(...WRITE_ROLES), policyController.createPolicy);
router.get('/', requireRole(...READ_ROLES), policyController.getPolicies);

// Policy Document Upload / Download / Delete
router.post('/:policyId/documents', requireRole(...WRITE_ROLES), uploadPolicyFile, policyController.uploadPolicyDocument);
router.get('/:policyId/documents', requireRole(...READ_ROLES), policyController.getPolicyDocuments);
router.get('/:policyId/documents/:docId/download', requireRole(...READ_ROLES), policyController.downloadPolicyDocument);
router.delete('/:policyId/documents/:docId', requireRole(...WRITE_ROLES), policyController.deletePolicyDocument);

// Policy Version Routes under Policy Scope
router.post('/:policyId/versions', requireRole(...WRITE_ROLES), policyController.createPolicyVersion);
router.get('/:policyId/versions', requireRole(...READ_ROLES), policyController.getPolicyVersions);

// Policy Approval Workflow Routes
router.post('/:id/submit-review', requireRole(...WRITE_ROLES), policyController.submitPolicyForReview);
router.post('/:id/start-review', requireRole(...REVIEW_ROLES), policyController.startPolicyReview);
router.post('/:id/approve', requireRole(...APPROVE_REJECT_ROLES), policyController.approvePolicy);
router.post('/:id/reject', requireRole(...APPROVE_REJECT_ROLES), policyController.rejectPolicy);
router.post('/:id/publish', requireRole(...WRITE_ROLES), policyController.publishPolicy);
router.get('/:id/audit-history', requireRole(...READ_ROLES), policyController.getPolicyAuditHistory);

// Single Policy Details / Update / Delete Routes
router.get('/:id', requireRole(...READ_ROLES), policyController.getPolicyById);
router.put('/:id', requireRole(...WRITE_ROLES), policyController.updatePolicy);
router.delete('/:id', requireRole('TENANT_ADMIN', 'SYSTEM_ADMIN'), policyController.deletePolicy);

module.exports = router;
