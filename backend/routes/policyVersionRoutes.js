const express = require('express');
const router = express.Router();
const policyController = require('../controllers/policyController');
const { authMiddleware } = require('../middleware/authMiddleware');
const { requireRole } = require('../middleware/roleMiddleware');

router.use(authMiddleware);

const READ_ROLES = ['POLICY_MGR', 'RISK_MANAGER', 'AUDITOR', 'SEC_OFFICER', 'TENANT_ADMIN', 'SYSTEM_ADMIN'];
const WRITE_ROLES = ['POLICY_MGR', 'TENANT_ADMIN', 'SYSTEM_ADMIN'];

// GET /api/policy-versions/:id - Get single policy version by ID
router.get('/:id', requireRole(...READ_ROLES), policyController.getPolicyVersionById);

// PUT /api/policy-versions/:id - Protected against overwriting approved/published versions
router.put('/:id', requireRole(...WRITE_ROLES), policyController.updatePolicyVersion);

// PUT /api/policy-versions/:id/review - Review policy version
router.put('/:id/review', requireRole(...WRITE_ROLES), policyController.reviewPolicyVersion);

// PUT /api/policy-versions/:id/approve - Approve policy version
router.put('/:id/approve', requireRole(...WRITE_ROLES), policyController.approvePolicyVersion);

module.exports = router;
