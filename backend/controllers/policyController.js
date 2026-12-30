const fs = require('node:fs');
const policyService = require('../services/policyService');

function getEffectiveTenantId(req, bodyTenantId, queryTenantId) {
  if (req.user && req.user.tenantId) {
    return Number(req.user.tenantId);
  }
  const fallback = bodyTenantId || queryTenantId;
  return fallback ? Number(fallback) : null;
}

function checkTenantConflict(req, payloadTenantId) {
  if (req.user && req.user.tenantId && payloadTenantId !== undefined && payloadTenantId !== null) {
    if (Number(payloadTenantId) !== Number(req.user.tenantId)) {
      return true;
    }
  }
  return false;
}

function getReqContext(req) {
  return {
    ip: req.ip || req.socket?.remoteAddress || null,
    userAgent: req.get('user-agent') || null,
  };
}

async function createPolicy(req, res) {
  try {
    const {
      tenant_id,
      policy_code,
      title,
      description,
      policy_type,
      owner_id,
      status,
      review_date,
      effective_date,
      expiry_date,
    } = req.body;

    if (checkTenantConflict(req, tenant_id)) {
      return res.status(400).json({ error: 'Tenant ID in request body conflicts with authenticated tenant' });
    }

    const effectiveTenantId = getEffectiveTenantId(req, tenant_id);
    const actingUserId = req.user ? Number(req.user.userId) : Number(owner_id);

    if (!effectiveTenantId || !policy_code || !title || !policy_type || !owner_id) {
      return res.status(400).json({
        error: 'Missing required fields: tenant_id, policy_code, title, policy_type, owner_id',
      });
    }

    if (!policyService.VALID_POLICY_TYPES.includes(policy_type)) {
      return res.status(400).json({
        error: `Invalid policy_type. Must be one of: ${policyService.VALID_POLICY_TYPES.join(', ')}`,
      });
    }

    if (status && !policyService.VALID_POLICY_STATUSES.includes(status)) {
      return res.status(400).json({
        error: `Invalid status. Must be one of: ${policyService.VALID_POLICY_STATUSES.join(', ')}`,
      });
    }

    const tenantExists = await policyService.checkTenantExists(effectiveTenantId);
    if (!tenantExists) {
      return res.status(400).json({ error: 'Invalid tenant_id: specified tenant does not exist' });
    }

    const ownerValid = await policyService.checkUserInTenant(owner_id, effectiveTenantId);
    if (!ownerValid) {
      return res.status(400).json({
        error: 'Invalid owner_id: user does not exist or does not belong to specified tenant',
      });
    }

    const policy = await policyService.createPolicy({
      tenant_id: effectiveTenantId,
      policy_code,
      title,
      description,
      policy_type,
      owner_id,
      status: status || 'DRAFT',
      review_date,
      effective_date,
      expiry_date,
      acting_user_id: actingUserId,
      reqContext: getReqContext(req),
    });

    return res.status(201).json({
      message: 'Policy created successfully',
      data: policy,
    });
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({ error: 'Policy code already exists for this tenant' });
    }
    if (error.status) {
      return res.status(error.status).json({ error: error.message });
    }
    console.error('Error creating policy:', error);
    return res.status(500).json({ error: 'Internal server error' });
  }
}

async function getPolicies(req, res) {
  try {
    const { status, policy_type, owner_id, search } = req.query;
    const effectiveTenantId = getEffectiveTenantId(req, null, req.query.tenant_id);

    if (!effectiveTenantId) {
      return res.status(400).json({ error: 'tenant_id query parameter is required' });
    }

    const policies = await policyService.getPolicies({
      tenant_id: effectiveTenantId,
      status,
      policy_type,
      owner_id,
      search,
    });

    return res.status(200).json({ data: policies });
  } catch (error) {
    console.error('Error fetching policies:', error);
    return res.status(500).json({ error: 'Internal server error' });
  }
}

async function getPolicyDashboard(req, res) {
  try {
    const effectiveTenantId = getEffectiveTenantId(req, null, req.query.tenant_id);
    if (!effectiveTenantId) {
      return res.status(400).json({ error: 'tenant_id is required' });
    }
    const dashboard = await policyService.getPolicyDashboard(effectiveTenantId);
    return res.status(200).json({ data: dashboard });
  } catch (error) {
    console.error('Error loading policy dashboard:', error);
    return res.status(500).json({ error: 'Internal server error' });
  }
}

async function getPolicyById(req, res) {
  try {
    const { id } = req.params;
    const effectiveTenantId = getEffectiveTenantId(req, null, req.query.tenant_id);

    if (!effectiveTenantId) {
      return res.status(400).json({ error: 'tenant_id query parameter is required' });
    }

    const policy = await policyService.getPolicyById(id, effectiveTenantId);
    if (!policy) {
      return res.status(404).json({ error: 'Policy not found' });
    }

    return res.status(200).json({ data: policy });
  } catch (error) {
    console.error('Error fetching policy by ID:', error);
    return res.status(500).json({ error: 'Internal server error' });
  }
}

async function updatePolicy(req, res) {
  try {
    const { id } = req.params;
    const bodyTenantId = req.body ? req.body.tenant_id : null;

    if (checkTenantConflict(req, bodyTenantId)) {
      return res.status(400).json({ error: 'Tenant ID in request body conflicts with authenticated tenant' });
    }

    const effectiveTenantId = getEffectiveTenantId(req, bodyTenantId, req.query.tenant_id);
    const actingUserId = req.user ? Number(req.user.userId) : null;

    if (!effectiveTenantId) {
      return res.status(400).json({ error: 'tenant_id is required' });
    }

    if (req.body.policy_type && !policyService.VALID_POLICY_TYPES.includes(req.body.policy_type)) {
      return res.status(400).json({
        error: `Invalid policy_type. Must be one of: ${policyService.VALID_POLICY_TYPES.join(', ')}`,
      });
    }

    if (req.body.status && !policyService.VALID_POLICY_STATUSES.includes(req.body.status)) {
      return res.status(400).json({
        error: `Invalid status. Must be one of: ${policyService.VALID_POLICY_STATUSES.join(', ')}`,
      });
    }

    const updated = await policyService.updatePolicy(
      id,
      req.body,
      effectiveTenantId,
      actingUserId,
      getReqContext(req)
    );
    return res.status(200).json({
      message: 'Policy updated successfully',
      data: updated,
    });
  } catch (error) {
    if (error.status) {
      return res.status(error.status).json({ error: error.message });
    }
    console.error('Error updating policy:', error);
    return res.status(500).json({ error: 'Internal server error' });
  }
}

async function deletePolicy(req, res) {
  try {
    const { id } = req.params;
    const effectiveTenantId = getEffectiveTenantId(req, req.body ? req.body.tenant_id : null, req.query.tenant_id);
    const actingUserId = req.user ? Number(req.user.userId) : null;

    if (!effectiveTenantId) {
      return res.status(400).json({ error: 'tenant_id is required' });
    }

    const success = await policyService.deletePolicy(id, effectiveTenantId, actingUserId, getReqContext(req));
    if (!success) {
      return res.status(404).json({ error: 'Policy not found or already deleted' });
    }

    return res.status(200).json({ message: 'Policy deleted successfully' });
  } catch (error) {
    console.error('Error deleting policy:', error);
    return res.status(500).json({ error: 'Internal server error' });
  }
}

async function submitPolicyForReview(req, res) {
  try {
    const tenantId = Number(req.user.tenantId);
    const actingUserId = Number(req.user.userId);
    const updated = await policyService.submitPolicyForReview(req.params.id, actingUserId, tenantId, {
      ...req.body,
      reqContext: getReqContext(req),
    });
    return res.status(200).json({ message: 'Policy submitted for review', data: updated });
  } catch (error) {
    if (error.status) return res.status(error.status).json({ error: error.message });
    console.error('Error submitting policy for review:', error);
    return res.status(500).json({ error: 'Internal server error' });
  }
}

async function startPolicyReview(req, res) {
  try {
    const tenantId = Number(req.user.tenantId);
    const actingUserId = Number(req.user.userId);
    const updated = await policyService.startPolicyReview(req.params.id, actingUserId, tenantId, {
      ...req.body,
      reqContext: getReqContext(req),
    });
    return res.status(200).json({ message: 'Policy moved to Under Review', data: updated });
  } catch (error) {
    if (error.status) return res.status(error.status).json({ error: error.message });
    console.error('Error starting policy review:', error);
    return res.status(500).json({ error: 'Internal server error' });
  }
}

async function approvePolicy(req, res) {
  try {
    const tenantId = Number(req.user.tenantId);
    const actingUserId = Number(req.user.userId);
    const updated = await policyService.approvePolicy(req.params.id, actingUserId, tenantId, {
      ...req.body,
      reqContext: getReqContext(req),
    });
    return res.status(200).json({ message: 'Policy approved successfully', data: updated });
  } catch (error) {
    if (error.status) return res.status(error.status).json({ error: error.message });
    console.error('Error approving policy:', error);
    return res.status(500).json({ error: 'Internal server error' });
  }
}

async function rejectPolicy(req, res) {
  try {
    const tenantId = Number(req.user.tenantId);
    const actingUserId = Number(req.user.userId);
    const updated = await policyService.rejectPolicy(req.params.id, actingUserId, tenantId, {
      ...req.body,
      reqContext: getReqContext(req),
    });
    return res.status(200).json({ message: 'Policy rejected', data: updated });
  } catch (error) {
    if (error.status) return res.status(error.status).json({ error: error.message });
    console.error('Error rejecting policy:', error);
    return res.status(500).json({ error: 'Internal server error' });
  }
}

async function publishPolicy(req, res) {
  try {
    const tenantId = Number(req.user.tenantId);
    const actingUserId = Number(req.user.userId);
    const updated = await policyService.publishPolicy(req.params.id, actingUserId, tenantId, {
      ...req.body,
      reqContext: getReqContext(req),
    });
    return res.status(200).json({ message: 'Policy published successfully', data: updated });
  } catch (error) {
    if (error.status) return res.status(error.status).json({ error: error.message });
    console.error('Error publishing policy:', error);
    return res.status(500).json({ error: 'Internal server error' });
  }
}

async function getPolicyAuditHistory(req, res) {
  try {
    const tenantId = Number(req.user.tenantId);
    const history = await policyService.getPolicyAuditHistory(req.params.id, tenantId);
    return res.status(200).json({ data: history });
  } catch (error) {
    if (error.status) return res.status(error.status).json({ error: error.message });
    console.error('Error fetching policy audit history:', error);
    return res.status(500).json({ error: 'Internal server error' });
  }
}

async function createPolicyVersion(req, res) {
  try {
    const { policyId } = req.params;
    const {
      tenant_id,
      version_number,
      version_label,
      content,
      change_summary,
      created_by,
    } = req.body;

    if (checkTenantConflict(req, tenant_id)) {
      return res.status(400).json({ error: 'Tenant ID in request body conflicts with authenticated tenant' });
    }

    const effectiveTenantId = getEffectiveTenantId(req, tenant_id);
    const effectiveCreatorId = created_by || (req.user ? Number(req.user.userId) : null);

    if (!effectiveTenantId || !policyId || version_number === undefined || !content || !effectiveCreatorId) {
      return res.status(400).json({
        error: 'Missing required fields: tenant_id, version_number, content, created_by',
      });
    }

    if (typeof content !== 'string' || content.trim() === '') {
      return res.status(400).json({ error: 'Content is required and must be a non-empty string' });
    }

    const version = await policyService.createPolicyVersion({
      tenant_id: effectiveTenantId,
      policy_id: policyId,
      version_number,
      version_label,
      content,
      change_summary,
      created_by: effectiveCreatorId,
      reqContext: getReqContext(req),
    });

    return res.status(201).json({
      message: 'Policy version created successfully',
      data: version,
    });
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({ error: 'Version number already exists for this policy' });
    }
    if (error.status) {
      return res.status(error.status).json({ error: error.message });
    }
    console.error('Error creating policy version:', error);
    return res.status(500).json({ error: 'Internal server error' });
  }
}

async function updatePolicyVersion(req, res) {
  try {
    const tenantId = Number(req.user.tenantId);
    const actingUserId = Number(req.user.userId);
    const version = await policyService.updatePolicyVersion(req.params.id, req.body, actingUserId, tenantId);
    return res.status(200).json({ message: 'Policy version updated successfully', data: version });
  } catch (error) {
    if (error.status) return res.status(error.status).json({ error: error.message });
    console.error('Error updating policy version:', error);
    return res.status(500).json({ error: 'Internal server error' });
  }
}

async function getPolicyVersions(req, res) {
  try {
    const { policyId } = req.params;
    const effectiveTenantId = getEffectiveTenantId(req, null, req.query.tenant_id);

    if (!effectiveTenantId) {
      return res.status(400).json({ error: 'tenant_id query parameter is required' });
    }

    const versions = await policyService.getPolicyVersions(policyId, effectiveTenantId);
    return res.status(200).json({ data: versions });
  } catch (error) {
    if (error.status) return res.status(error.status).json({ error: error.message });
    console.error('Error fetching policy versions:', error);
    return res.status(500).json({ error: 'Internal server error' });
  }
}

async function getPolicyVersionById(req, res) {
  try {
    const { id } = req.params;
    const effectiveTenantId = getEffectiveTenantId(req, null, req.query.tenant_id);

    if (!effectiveTenantId) {
      return res.status(400).json({ error: 'tenant_id query parameter is required' });
    }

    const version = await policyService.getPolicyVersionById(id, effectiveTenantId);
    if (!version) {
      return res.status(404).json({ error: 'Policy version not found' });
    }

    return res.status(200).json({ data: version });
  } catch (error) {
    console.error('Error fetching policy version by ID:', error);
    return res.status(500).json({ error: 'Internal server error' });
  }
}

async function reviewPolicyVersion(req, res) {
  try {
    const { id } = req.params;
    const { tenant_id, reviewer_id, review_comments } = req.body;

    if (checkTenantConflict(req, tenant_id)) {
      return res.status(400).json({ error: 'Tenant ID in request body conflicts with authenticated tenant' });
    }

    const effectiveTenantId = getEffectiveTenantId(req, tenant_id);
    const effectiveReviewerId = reviewer_id || (req.user ? Number(req.user.userId) : null);

    if (!effectiveTenantId || !effectiveReviewerId) {
      return res.status(400).json({ error: 'Missing required fields: tenant_id, reviewer_id' });
    }

    const version = await policyService.reviewPolicyVersion(id, effectiveReviewerId, effectiveTenantId, review_comments);
    return res.status(200).json({
      message: 'Policy version reviewed successfully',
      data: version,
    });
  } catch (error) {
    if (error.status) return res.status(error.status).json({ error: error.message });
    console.error('Error reviewing policy version:', error);
    return res.status(500).json({ error: 'Internal server error' });
  }
}

async function approvePolicyVersion(req, res) {
  try {
    const { id } = req.params;
    const { tenant_id, approver_id, set_as_current, approval_comments } = req.body;

    if (checkTenantConflict(req, tenant_id)) {
      return res.status(400).json({ error: 'Tenant ID in request body conflicts with authenticated tenant' });
    }

    const effectiveTenantId = getEffectiveTenantId(req, tenant_id);
    const effectiveApproverId = approver_id || (req.user ? Number(req.user.userId) : null);

    if (!effectiveTenantId || !effectiveApproverId) {
      return res.status(400).json({ error: 'Missing required fields: tenant_id, approver_id' });
    }

    const version = await policyService.approvePolicyVersion(
      id,
      effectiveApproverId,
      effectiveTenantId,
      set_as_current !== false,
      approval_comments
    );
    return res.status(200).json({
      message: 'Policy version approved successfully',
      data: version,
    });
  } catch (error) {
    if (error.status) return res.status(error.status).json({ error: error.message });
    console.error('Error approving policy version:', error);
    return res.status(500).json({ error: 'Internal server error' });
  }
}

async function uploadPolicyDocument(req, res) {
  try {
    const tenantId = Number(req.user.tenantId);
    const actingUserId = Number(req.user.userId);
    const versionId = req.body?.version_id || null;
    const doc = await policyService.uploadPolicyDocument({
      tenantId,
      policyId: req.params.policyId,
      versionId,
      file: req.file,
      uploadedBy: actingUserId,
      reqContext: getReqContext(req),
    });
    return res.status(201).json({ message: 'Policy document uploaded successfully', data: doc });
  } catch (error) {
    if (error.status) return res.status(error.status).json({ error: error.message });
    console.error('Error uploading policy document:', error);
    return res.status(500).json({ error: 'Internal server error' });
  }
}

async function getPolicyDocuments(req, res) {
  try {
    const tenantId = Number(req.user.tenantId);
    const docs = await policyService.getPolicyDocuments(req.params.policyId, tenantId);
    return res.status(200).json({ data: docs });
  } catch (error) {
    if (error.status) return res.status(error.status).json({ error: error.message });
    console.error('Error listing policy documents:', error);
    return res.status(500).json({ error: 'Internal server error' });
  }
}

async function downloadPolicyDocument(req, res) {
  try {
    const tenantId = Number(req.user.tenantId);
    const actingUserId = Number(req.user.userId);
    const { doc, absolutePath } = await policyService.getPolicyDocumentForDownload(
      req.params.policyId,
      req.params.docId,
      actingUserId,
      tenantId,
      getReqContext(req)
    );

    if (!fs.existsSync(absolutePath)) {
      return res.status(404).json({ error: 'Stored document file is unavailable on server' });
    }

    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Type', doc.mime_type || 'application/octet-stream');
    return res.download(absolutePath, doc.original_file_name);
  } catch (error) {
    if (error.status) return res.status(error.status).json({ error: error.message });
    console.error('Error downloading policy document:', error);
    return res.status(500).json({ error: 'Internal server error' });
  }
}

async function deletePolicyDocument(req, res) {
  try {
    const tenantId = Number(req.user.tenantId);
    const actingUserId = Number(req.user.userId);
    await policyService.deletePolicyDocument(
      req.params.policyId,
      req.params.docId,
      actingUserId,
      tenantId,
      getReqContext(req)
    );
    return res.status(200).json({ message: 'Policy document deleted successfully' });
  } catch (error) {
    if (error.status) return res.status(error.status).json({ error: error.message });
    console.error('Error deleting policy document:', error);
    return res.status(500).json({ error: 'Internal server error' });
  }
}

module.exports = {
  createPolicy,
  getPolicies,
  getPolicyDashboard,
  getPolicyById,
  updatePolicy,
  deletePolicy,
  submitPolicyForReview,
  startPolicyReview,
  approvePolicy,
  rejectPolicy,
  publishPolicy,
  getPolicyAuditHistory,
  createPolicyVersion,
  updatePolicyVersion,
  getPolicyVersions,
  getPolicyVersionById,
  reviewPolicyVersion,
  approvePolicyVersion,
  uploadPolicyDocument,
  getPolicyDocuments,
  downloadPolicyDocument,
  deletePolicyDocument,
};
