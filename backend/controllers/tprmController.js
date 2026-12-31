const tprmService = require('../services/tprmService');

function sendError(res, err, fallback = 'Internal server error') {
  const status = err && Number.isInteger(err.status) ? err.status : 500;
  if (status >= 500) {
    console.error(`[TPRMController] ${fallback}:`, err);
    return res.status(500).json({ error: fallback });
  }
  return res.status(status).json({ error: err.message });
}

function getReqContext(req) {
  return { ip: req.ip, userAgent: req.headers['user-agent'] };
}

// Legacy Vendor + Score Endpoints
async function listVendors(req, res) {
  try {
    const data = await tprmService.listVendors(req.user.tenantId, req.query);
    return res.status(200).json({ data });
  } catch (err) {
    return sendError(res, err);
  }
}

async function getVendorById(req, res) {
  try {
    const vendor = await tprmService.getVendorById(req.user.tenantId, req.params.id);
    if (!vendor) return res.status(404).json({ error: 'Vendor not found' });
    return res.status(200).json({ data: vendor });
  } catch (err) {
    return sendError(res, err);
  }
}

async function createVendor(req, res) {
  try {
    const vendor = await tprmService.createVendor(req.user.userId, req.user.tenantId, req.body, getReqContext(req));
    return res.status(201).json({ message: 'Vendor created successfully', data: vendor });
  } catch (err) {
    return sendError(res, err);
  }
}

async function createTPRMAssessment(req, res) {
  try {
    const assessment = await tprmService.createTPRMAssessment(
      req.user.userId,
      req.user.tenantId,
      req.params.vendorId,
      req.body,
      getReqContext(req)
    );
    return res.status(201).json({ message: 'TPRM assessment created successfully', data: assessment });
  } catch (err) {
    return sendError(res, err);
  }
}

async function addTPRMFinding(req, res) {
  try {
    const finding = await tprmService.addTPRMFinding(req.user.userId, req.user.tenantId, req.params.vendorId, req.body);
    return res.status(201).json({ message: 'TPRM finding recorded', data: finding });
  } catch (err) {
    return sendError(res, err);
  }
}

// Participants Picker
async function listParticipants(req, res) {
  try {
    const data = await tprmService.listParticipants(req.user.tenantId);
    return res.status(200).json({ data });
  } catch (err) {
    return sendError(res, err);
  }
}

// Question Bank Management
async function listQuestionBankVersions(req, res) {
  try {
    const data = await tprmService.listQuestionBankVersions(req.user.tenantId);
    return res.status(200).json({ data });
  } catch (err) {
    return sendError(res, err);
  }
}

async function getQuestionBankVersionDetails(req, res) {
  try {
    const data = await tprmService.getQuestionBankVersionDetails(req.user.tenantId, req.params.versionId);
    return res.status(200).json({ data });
  } catch (err) {
    return sendError(res, err);
  }
}

async function createQuestionBankVersion(req, res) {
  try {
    const data = await tprmService.createQuestionBankVersion(
      req.user.userId,
      req.user.tenantId,
      req.body,
      getReqContext(req)
    );
    return res.status(201).json({ message: 'Questionnaire version created', data });
  } catch (err) {
    return sendError(res, err);
  }
}

async function updateQuestionBankVersion(req, res) {
  try {
    const data = await tprmService.updateQuestionBankVersion(
      req.user.userId,
      req.user.tenantId,
      req.params.versionId,
      req.body
    );
    return res.status(200).json({ message: 'Questionnaire version updated', data });
  } catch (err) {
    return sendError(res, err);
  }
}

async function addQuestionToVersion(req, res) {
  try {
    const data = await tprmService.addQuestionToVersion(
      req.user.userId,
      req.user.tenantId,
      req.params.versionId,
      req.body
    );
    return res.status(201).json({ message: 'Question added to questionnaire version', data });
  } catch (err) {
    return sendError(res, err);
  }
}

// Official Questionnaire V2.0 Workflow
async function listAssessments(req, res) {
  try {
    const data = await tprmService.listAssessments(req.user, req.user.tenantId, req.query);
    return res.status(200).json({ data });
  } catch (err) {
    return sendError(res, err);
  }
}

async function createQuestionnaireAssessment(req, res) {
  try {
    const data = await tprmService.createQuestionnaireAssessment(
      req.user.userId,
      req.user.tenantId,
      req.body,
      getReqContext(req)
    );
    return res.status(201).json({ message: 'Vendor questionnaire assessment created', data });
  } catch (err) {
    return sendError(res, err);
  }
}

async function getQuestionnaireAssessmentById(req, res) {
  try {
    const data = await tprmService.getQuestionnaireAssessmentById(req.user, req.user.tenantId, req.params.id);
    return res.status(200).json({ data });
  } catch (err) {
    return sendError(res, err);
  }
}

async function shareAssessment(req, res) {
  try {
    const data = await tprmService.shareAssessment(
      req.user.userId,
      req.user.tenantId,
      req.params.id,
      req.body,
      getReqContext(req)
    );
    return res.status(200).json({ message: 'Questionnaire shared with vendor', data });
  } catch (err) {
    return sendError(res, err);
  }
}

async function saveVendorResponses(req, res) {
  try {
    const data = await tprmService.saveVendorResponses(
      req.user,
      req.user.tenantId,
      req.params.id,
      req.body,
      getReqContext(req)
    );
    return res.status(200).json({ message: 'Draft responses saved', data });
  } catch (err) {
    return sendError(res, err);
  }
}

async function submitVendorAssessment(req, res) {
  try {
    const data = await tprmService.submitVendorAssessment(
      req.user,
      req.user.tenantId,
      req.params.id,
      getReqContext(req)
    );
    return res.status(200).json({ message: 'Assessment submitted for review', data });
  } catch (err) {
    return sendError(res, err);
  }
}

async function startEvaluatorReview(req, res) {
  try {
    const data = await tprmService.startEvaluatorReview(
      req.user.userId,
      req.user.tenantId,
      req.params.id,
      getReqContext(req)
    );
    return res.status(200).json({ message: 'Assessment review started', data });
  } catch (err) {
    return sendError(res, err);
  }
}

async function saveEvaluatorRatings(req, res) {
  try {
    const data = await tprmService.saveEvaluatorRatings(
      req.user.userId,
      req.user.tenantId,
      req.params.id,
      req.body,
      getReqContext(req)
    );
    return res.status(200).json({ message: 'Evaluator risk ratings and conclusions saved', data });
  } catch (err) {
    return sendError(res, err);
  }
}

async function finalizeAssessment(req, res) {
  try {
    const data = await tprmService.finalizeAssessment(
      req.user.userId,
      req.user.tenantId,
      req.params.id,
      req.body,
      getReqContext(req)
    );
    return res.status(200).json({ message: 'Assessment outcome recorded', data });
  } catch (err) {
    return sendError(res, err);
  }
}

// Evidence Uploads
async function uploadQuestionEvidence(req, res) {
  try {
    const data = await tprmService.uploadQuestionEvidence({
      user: req.user,
      tenantId: req.user.tenantId,
      assessmentId: req.params.id,
      questionId: req.params.questionId,
      file: req.file || null,
      reqContext: getReqContext(req),
    });
    return res.status(201).json({ message: 'Evidence uploaded', data });
  } catch (err) {
    return sendError(res, err);
  }
}

async function downloadQuestionEvidence(req, res) {
  try {
    const { evidence, fullPath } = await tprmService.getQuestionEvidenceForDownload(
      req.user,
      req.user.tenantId,
      req.params.id,
      req.params.evidenceId,
      getReqContext(req)
    );
    res.setHeader('X-Content-Type-Options', 'nosniff');
    return res.download(fullPath, evidence.original_file_name || 'tprm-evidence');
  } catch (err) {
    return sendError(res, err);
  }
}

async function deleteQuestionEvidence(req, res) {
  try {
    const data = await tprmService.deleteQuestionEvidence(
      req.user,
      req.user.tenantId,
      req.params.id,
      req.params.evidenceId,
      getReqContext(req)
    );
    return res.status(200).json({ message: 'Evidence removed', data });
  } catch (err) {
    return sendError(res, err);
  }
}

module.exports = {
  listVendors,
  getVendorById,
  createVendor,
  createTPRMAssessment,
  addTPRMFinding,
  listParticipants,
  listQuestionBankVersions,
  getQuestionBankVersionDetails,
  createQuestionBankVersion,
  updateQuestionBankVersion,
  addQuestionToVersion,
  listAssessments,
  createQuestionnaireAssessment,
  getQuestionnaireAssessmentById,
  shareAssessment,
  saveVendorResponses,
  submitVendorAssessment,
  startEvaluatorReview,
  saveEvaluatorRatings,
  finalizeAssessment,
  uploadQuestionEvidence,
  downloadQuestionEvidence,
  deleteQuestionEvidence,
};
