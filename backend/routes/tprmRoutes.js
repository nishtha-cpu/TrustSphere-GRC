const express = require('express');
const router = express.Router();
const tprmController = require('../controllers/tprmController');
const { authMiddleware } = require('../middleware/authMiddleware');
const { requireRole, getUserActiveRoles } = require('../middleware/roleMiddleware');
const { createUploadMiddleware } = require('../utils/fileStorage');

const ALLOWED_ROLES = ['SYSTEM_ADMIN', 'TENANT_ADMIN', 'RISK_MANAGER', 'AUDITOR', 'POLICY_MGR', 'SEC_OFFICER'];
const EVALUATOR_WRITE_ROLES = ['SYSTEM_ADMIN', 'TENANT_ADMIN', 'RISK_MANAGER', 'SEC_OFFICER'];

const uploadEvidenceFile = createUploadMiddleware('file');

// Middleware that attaches authoritative DB roles onto req.user WITHOUT blocking assigned Vendor respondents.
// Fine-grained ownership / read-only / evaluator guards are enforced inside tprmService per endpoint.
async function attachUserRoles(req, res, next) {
  try {
    if (!req.user || !req.user.userId || !req.user.tenantId) {
      return res.status(401).json({ error: 'Unauthorized: Authentication required' });
    }
    req.user.roles = await getUserActiveRoles(req.user.userId, req.user.tenantId);
    return next();
  } catch (err) {
    console.error('Failed to resolve user roles in TPRM routes:', err);
    return res.status(500).json({ error: 'Internal server error' });
  }
}

router.use(authMiddleware);

// Existing Vendor Directory & Legacy Score Assessments (Preserved)
router.get('/vendors', requireRole(...ALLOWED_ROLES), tprmController.listVendors);
router.post('/vendors', requireRole(...EVALUATOR_WRITE_ROLES), tprmController.createVendor);
router.get('/vendors/:id', requireRole(...ALLOWED_ROLES), tprmController.getVendorById);
router.post('/vendors/:vendorId/assessments', requireRole(...EVALUATOR_WRITE_ROLES), tprmController.createTPRMAssessment);
router.post('/vendors/:vendorId/findings', requireRole(...EVALUATOR_WRITE_ROLES), tprmController.addTPRMFinding);

// Participant Lookup for Evaluator / Vendor Assignment
router.get('/participants', requireRole(...EVALUATOR_WRITE_ROLES), tprmController.listParticipants);

// Official Question Bank & Versioning
router.get('/question-bank/versions', requireRole(...ALLOWED_ROLES), tprmController.listQuestionBankVersions);
router.get('/question-bank/versions/:versionId', requireRole(...ALLOWED_ROLES), tprmController.getQuestionBankVersionDetails);
router.post('/question-bank/versions', requireRole(...EVALUATOR_WRITE_ROLES), tprmController.createQuestionBankVersion);
router.put('/question-bank/versions/:versionId', requireRole(...EVALUATOR_WRITE_ROLES), tprmController.updateQuestionBankVersion);
router.post('/question-bank/versions/:versionId/questions', requireRole(...EVALUATOR_WRITE_ROLES), tprmController.addQuestionToVersion);

// Questionnaire V2.0 Vendor Assessment Workflow
router.get('/assessments', attachUserRoles, tprmController.listAssessments);
router.post('/assessments', requireRole(...EVALUATOR_WRITE_ROLES), tprmController.createQuestionnaireAssessment);
router.get('/assessments/:id', attachUserRoles, tprmController.getQuestionnaireAssessmentById);
router.post('/assessments/:id/share', requireRole(...EVALUATOR_WRITE_ROLES), tprmController.shareAssessment);
router.put('/assessments/:id/responses', attachUserRoles, tprmController.saveVendorResponses);
router.post('/assessments/:id/submit', attachUserRoles, tprmController.submitVendorAssessment);

// PrayogBharti Evaluator Review, Risk Rating, Conclusion & Finalization (Vendors & Auditors strictly blocked with 403)
router.post('/assessments/:id/start-review', requireRole(...EVALUATOR_WRITE_ROLES), tprmController.startEvaluatorReview);
router.put('/assessments/:id/evaluate', requireRole(...EVALUATOR_WRITE_ROLES), tprmController.saveEvaluatorRatings);
router.post('/assessments/:id/finalize', requireRole(...EVALUATOR_WRITE_ROLES), tprmController.finalizeAssessment);

// Question-Level Evidence Upload / Download / Delete
router.post('/assessments/:id/questions/:questionId/evidence', attachUserRoles, uploadEvidenceFile, tprmController.uploadQuestionEvidence);
router.get('/assessments/:id/evidence/:evidenceId/download', attachUserRoles, tprmController.downloadQuestionEvidence);
router.delete('/assessments/:id/evidence/:evidenceId', attachUserRoles, tprmController.deleteQuestionEvidence);

module.exports = router;
