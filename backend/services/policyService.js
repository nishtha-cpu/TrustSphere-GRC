const pool = require('../config/database');
const { logSystemEvent } = require('./systemAuditService');
const { createNotification } = require('./notificationService');
const {
  POLICY_DOC_RULES,
  persistUploadedFile,
  resolveSafeStoragePath,
  removeStoredFile,
} = require('../utils/fileStorage');

/**
 * Service to handle Policy Management, Versioning, Document Upload & Approval Workflow
 */

const VALID_POLICY_TYPES = [
  'INFORMATION_SECURITY',
  'PRIVACY',
  'ACCESS_CONTROL',
  'INCIDENT_RESPONSE',
  'BUSINESS_CONTINUITY',
  'DATA_RETENTION',
  'ACCEPTABLE_USE',
  'THIRD_PARTY',
  'OTHER',
];

const VALID_POLICY_STATUSES = [
  'DRAFT',
  'SUBMITTED_FOR_REVIEW',
  'UNDER_REVIEW',
  'APPROVED',
  'REJECTED',
  'PUBLISHED',
  'ARCHIVED',
];

function normalizeOptionalDateInput(value, fieldName = 'date') {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) {
      const err = new Error(`Invalid date for ${fieldName}`);
      err.status = 400;
      throw err;
    }
    const y = value.getFullYear();
    const m = String(value.getMonth() + 1).padStart(2, '0');
    const d = String(value.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  const trimmed = String(value).trim();
  if (trimmed === '') return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(trimmed);
  if (!match) {
    const err = new Error(`Invalid date format for ${fieldName}. Expected YYYY-MM-DD`);
    err.status = 400;
    throw err;
  }
  return `${match[1]}-${match[2]}-${match[3]}`;
}

function normalizeOptionalText(value) {
  if (value === undefined) return undefined;
  if (value === null) return null;
  const trimmed = String(value).trim();
  return trimmed === '' ? null : trimmed;
}

async function recordPolicyHistory(
  connection,
  {
    tenant_id,
    policy_id,
    version_id = null,
    action,
    from_status = null,
    to_status = null,
    performed_by,
    assigned_reviewer_id = null,
    assigned_approver_id = null,
    comments = null,
  }
) {
  try {
    await connection.query(
      `INSERT INTO policy_audit_history
       (tenant_id, policy_id, version_id, action, from_status, to_status, performed_by, assigned_reviewer_id, assigned_approver_id, comments)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        tenant_id,
        policy_id,
        version_id,
        action,
        from_status,
        to_status,
        performed_by,
        assigned_reviewer_id,
        assigned_approver_id,
        comments,
      ]
    );
  } catch (err) {
    if (err.code !== 'ER_NO_SUCH_TABLE' && err.code !== 'ER_BAD_FIELD_ERROR') {
      throw err;
    }
  }
}

async function checkTenantExists(tenant_id, connection = pool) {
  const [rows] = await connection.query(
    `SELECT id FROM tenants WHERE id = ? AND deleted_at IS NULL`,
    [tenant_id]
  );
  return rows.length > 0;
}

async function checkUserInTenant(user_id, tenant_id, connection = pool) {
  const [rows] = await connection.query(
    `SELECT id, first_name, last_name, email FROM users WHERE id = ? AND tenant_id = ? AND deleted_at IS NULL`,
    [user_id, tenant_id]
  );
  return rows.length > 0;
}

async function createPolicy({
  tenant_id,
  policy_code,
  title,
  description = null,
  policy_type = 'INFORMATION_SECURITY',
  owner_id,
  status = 'DRAFT',
  review_date = null,
  effective_date = null,
  expiry_date = null,
  acting_user_id = null,
  reqContext = {},
}) {
  const normReviewDate = normalizeOptionalDateInput(review_date, 'review_date') ?? null;
  const normEffectiveDate = normalizeOptionalDateInput(effective_date, 'effective_date') ?? null;
  const normExpiryDate = normalizeOptionalDateInput(expiry_date, 'expiry_date') ?? null;
  const normDescription = normalizeOptionalText(description) ?? null;

  const [result] = await pool.query(
    `INSERT INTO policies (
      tenant_id,
      policy_code,
      title,
      description,
      policy_type,
      owner_id,
      status,
      review_date,
      effective_date,
      expiry_date
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      tenant_id,
      String(policy_code).trim(),
      String(title).trim(),
      normDescription,
      policy_type,
      owner_id,
      status,
      normReviewDate,
      normEffectiveDate,
      normExpiryDate,
    ]
  );

  const policyId = result.insertId;
  await recordPolicyHistory(pool, {
    tenant_id,
    policy_id: policyId,
    action: 'POLICY_CREATED',
    from_status: null,
    to_status: status,
    performed_by: acting_user_id || owner_id,
    comments: `Policy "${String(title).trim()}" created`,
  });

  await logSystemEvent(
    tenant_id,
    acting_user_id || owner_id,
    null,
    'CREATE_POLICY',
    'POLICY',
    'POLICY',
    policyId,
    { policy_code, title, status },
    reqContext
  );

  return getPolicyById(policyId, tenant_id);
}

async function getPolicies({ tenant_id, status, policy_type, owner_id, search }) {
  let query = `
    SELECT
      p.id,
      p.tenant_id,
      p.policy_code,
      p.title,
      p.description,
      p.policy_type,
      p.owner_id,
      CONCAT(u.first_name, ' ', u.last_name) AS owner_name,
      u.email AS owner_email,
      p.status,
      p.current_version_id,
      v.version_label AS current_version_label,
      v.version_number AS current_version_number,
      p.reviewer_id,
      CONCAT(rev_u.first_name, ' ', rev_u.last_name) AS reviewer_name,
      p.approver_id,
      CONCAT(app_u.first_name, ' ', app_u.last_name) AS approver_name,
      p.submitted_at,
      p.reviewed_at,
      p.approved_at,
      p.rejected_at,
      p.published_at,
      p.rejection_reason,
      p.review_date,
      p.effective_date,
      p.expiry_date,
      (SELECT COUNT(*) FROM policy_documents pd WHERE pd.policy_id = p.id AND pd.tenant_id = p.tenant_id AND pd.deleted_at IS NULL) AS document_count,
      (SELECT COUNT(*) FROM policy_versions pv WHERE pv.policy_id = p.id AND pv.tenant_id = p.tenant_id AND pv.deleted_at IS NULL) AS version_count,
      p.created_at,
      p.updated_at
    FROM policies p
    JOIN users u ON p.owner_id = u.id AND u.deleted_at IS NULL
    LEFT JOIN policy_versions v ON p.current_version_id = v.id AND v.deleted_at IS NULL
    LEFT JOIN users rev_u ON p.reviewer_id = rev_u.id AND rev_u.deleted_at IS NULL
    LEFT JOIN users app_u ON p.approver_id = app_u.id AND app_u.deleted_at IS NULL
    WHERE p.tenant_id = ? AND p.deleted_at IS NULL
  `;

  const queryParams = [tenant_id];

  if (status) {
    query += ` AND p.status = ?`;
    queryParams.push(status);
  }
  if (policy_type) {
    query += ` AND p.policy_type = ?`;
    queryParams.push(policy_type);
  }
  if (owner_id) {
    query += ` AND p.owner_id = ?`;
    queryParams.push(owner_id);
  }
  if (search && search.trim() !== '') {
    query += ` AND (p.policy_code LIKE ? OR p.title LIKE ?)`;
    const term = `%${search.trim()}%`;
    queryParams.push(term, term);
  }

  query += ` ORDER BY p.updated_at DESC, p.id DESC`;

  const [rows] = await pool.query(query, queryParams);
  return rows;
}

async function getPolicyDashboard(tenant_id) {
  const [countRows] = await pool.query(
    `SELECT
       COUNT(*) AS total_policies,
       SUM(CASE WHEN status = 'DRAFT' THEN 1 ELSE 0 END) AS draft_policies,
       SUM(CASE WHEN status = 'SUBMITTED_FOR_REVIEW' THEN 1 ELSE 0 END) AS submitted_for_review_policies,
       SUM(CASE WHEN status = 'UNDER_REVIEW' THEN 1 ELSE 0 END) AS under_review_policies,
       SUM(CASE WHEN status IN ('SUBMITTED_FOR_REVIEW', 'UNDER_REVIEW') THEN 1 ELSE 0 END) AS pending_approvals,
       SUM(CASE WHEN status = 'APPROVED' THEN 1 ELSE 0 END) AS approved_policies,
       SUM(CASE WHEN status = 'REJECTED' THEN 1 ELSE 0 END) AS rejected_policies,
       SUM(CASE WHEN status = 'PUBLISHED' THEN 1 ELSE 0 END) AS published_policies,
       SUM(CASE WHEN status = 'ARCHIVED' THEN 1 ELSE 0 END) AS archived_policies
     FROM policies
     WHERE tenant_id = ? AND deleted_at IS NULL`,
    [tenant_id]
  );

  const [recentlyUpdated] = await pool.query(
    `SELECT
       p.id,
       p.policy_code,
       p.title,
       p.policy_type,
       p.status,
       p.updated_at,
       CONCAT(u.first_name, ' ', u.last_name) AS owner_name,
       v.version_label AS current_version_label
     FROM policies p
     JOIN users u ON p.owner_id = u.id AND u.deleted_at IS NULL
     LEFT JOIN policy_versions v ON p.current_version_id = v.id AND v.deleted_at IS NULL
     WHERE p.tenant_id = ? AND p.deleted_at IS NULL
     ORDER BY p.updated_at DESC, p.id DESC
     LIMIT 6`,
    [tenant_id]
  );

  const [recentVersions] = await pool.query(
    `SELECT
       v.id,
       v.policy_id,
       p.policy_code,
       p.title AS policy_title,
       v.version_number,
       v.version_label,
       v.status,
       v.change_summary,
       CONCAT(c_u.first_name, ' ', c_u.last_name) AS created_by_name,
       v.created_at
     FROM policy_versions v
     JOIN policies p ON v.policy_id = p.id AND p.deleted_at IS NULL
     JOIN users c_u ON v.created_by = c_u.id AND c_u.deleted_at IS NULL
     WHERE v.tenant_id = ? AND v.deleted_at IS NULL
     ORDER BY v.id DESC
     LIMIT 8`,
    [tenant_id]
  );

  const [docCountRows] = await pool.query(
    `SELECT COUNT(*) AS total_documents FROM policy_documents WHERE tenant_id = ? AND deleted_at IS NULL`,
    [tenant_id]
  );

  const s = countRows[0] || {};
  return {
    summary: {
      total_policies: Number(s.total_policies || 0),
      draft_policies: Number(s.draft_policies || 0),
      submitted_for_review_policies: Number(s.submitted_for_review_policies || 0),
      under_review_policies: Number(s.under_review_policies || 0),
      pending_approvals: Number(s.pending_approvals || 0),
      approved_policies: Number(s.approved_policies || 0),
      rejected_policies: Number(s.rejected_policies || 0),
      published_policies: Number(s.published_policies || 0),
      archived_policies: Number(s.archived_policies || 0),
      total_documents: Number(docCountRows[0]?.total_documents || 0),
    },
    recently_updated: recentlyUpdated,
    recent_versions: recentVersions,
  };
}

async function getPolicyById(id, tenant_id, connection = pool) {
  const query = `
    SELECT
      p.id,
      p.tenant_id,
      p.policy_code,
      p.title,
      p.description,
      p.policy_type,
      p.owner_id,
      CONCAT(u.first_name, ' ', u.last_name) AS owner_name,
      u.email AS owner_email,
      p.status,
      p.current_version_id,
      v.version_number AS current_version_number,
      v.version_label AS current_version_label,
      v.content AS current_version_content,
      v.change_summary AS current_version_change_summary,
      v.approved_at AS current_version_approved_at,
      v.published_at AS current_version_published_at,
      CONCAT(c_u.first_name, ' ', c_u.last_name) AS current_version_created_by_name,
      p.submitted_by,
      CONCAT(sub_u.first_name, ' ', sub_u.last_name) AS submitted_by_name,
      p.submitted_at,
      p.reviewer_id,
      CONCAT(rev_u.first_name, ' ', rev_u.last_name) AS reviewer_name,
      p.reviewed_at,
      p.review_comments,
      p.approver_id,
      CONCAT(app_u.first_name, ' ', app_u.last_name) AS approver_name,
      p.approved_at,
      p.approval_comments,
      p.rejected_by,
      CONCAT(rej_u.first_name, ' ', rej_u.last_name) AS rejected_by_name,
      p.rejected_at,
      p.rejection_reason,
      p.published_by,
      CONCAT(pub_u.first_name, ' ', pub_u.last_name) AS published_by_name,
      p.published_at,
      p.review_date,
      p.effective_date,
      p.expiry_date,
      p.created_at,
      p.updated_at
    FROM policies p
    JOIN users u ON p.owner_id = u.id AND u.deleted_at IS NULL
    LEFT JOIN policy_versions v ON p.current_version_id = v.id AND v.deleted_at IS NULL
    LEFT JOIN users c_u ON v.created_by = c_u.id
    LEFT JOIN users sub_u ON p.submitted_by = sub_u.id
    LEFT JOIN users rev_u ON p.reviewer_id = rev_u.id
    LEFT JOIN users app_u ON p.approver_id = app_u.id
    LEFT JOIN users rej_u ON p.rejected_by = rej_u.id
    LEFT JOIN users pub_u ON p.published_by = pub_u.id
    WHERE p.id = ? AND p.tenant_id = ? AND p.deleted_at IS NULL
  `;

  const [rows] = await connection.query(query, [id, tenant_id]);
  return rows.length ? rows[0] : null;
}

async function updatePolicy(id, updateData, tenant_id, acting_user_id = null, reqContext = {}) {
  const existing = await getPolicyById(id, tenant_id);
  if (!existing) {
    const err = new Error('Policy not found or deleted');
    err.status = 404;
    throw err;
  }

  if (existing.status === 'ARCHIVED' && updateData.status !== 'ARCHIVED') {
    const err = new Error('Cannot update an archived policy');
    err.status = 400;
    throw err;
  }

  if (updateData.owner_id) {
    const ownerValid = await checkUserInTenant(updateData.owner_id, tenant_id);
    if (!ownerValid) {
      const err = new Error('Invalid owner_id: user does not exist or does not belong to specified tenant');
      err.status = 400;
      throw err;
    }
  }

  const targetStatus = updateData.status !== undefined ? updateData.status : existing.status;
  const targetCurrentVersionId = updateData.current_version_id !== undefined
    ? updateData.current_version_id
    : existing.current_version_id;

  if (targetStatus === 'PUBLISHED') {
    if (!targetCurrentVersionId) {
      const err = new Error('Cannot publish policy without a current version');
      err.status = 400;
      throw err;
    }

    const [vRows] = await pool.query(
      `SELECT id, policy_id, tenant_id, approved_at, approved_by
       FROM policy_versions
       WHERE id = ? AND tenant_id = ? AND deleted_at IS NULL`,
      [targetCurrentVersionId, tenant_id]
    );

    if (vRows.length === 0 || Number(vRows[0].policy_id) !== Number(id)) {
      const err = new Error('Invalid current_version_id: version does not exist or belong to this policy');
      err.status = 400;
      throw err;
    }

    if (!vRows[0].approved_at && !vRows[0].approved_by) {
      const err = new Error('Cannot publish policy: referenced current version has not been approved');
      err.status = 400;
      throw err;
    }
  }

  const nextTitle = updateData.title !== undefined ? String(updateData.title).trim() : existing.title;
  if (!nextTitle) {
    const err = new Error('Policy title cannot be empty');
    err.status = 400;
    throw err;
  }

  const nextDescription = updateData.description !== undefined
    ? normalizeOptionalText(updateData.description)
    : existing.description;
  const nextType = updateData.policy_type !== undefined ? updateData.policy_type : existing.policy_type;
  const nextOwner = updateData.owner_id !== undefined ? updateData.owner_id : existing.owner_id;
  const nextReviewDate = updateData.review_date !== undefined
    ? normalizeOptionalDateInput(updateData.review_date, 'review_date')
    : existing.review_date;
  const nextEffectiveDate = updateData.effective_date !== undefined
    ? normalizeOptionalDateInput(updateData.effective_date, 'effective_date')
    : existing.effective_date;
  const nextExpiryDate = updateData.expiry_date !== undefined
    ? normalizeOptionalDateInput(updateData.expiry_date, 'expiry_date')
    : existing.expiry_date;

  await pool.query(
    `UPDATE policies
     SET
       title = ?,
       description = ?,
       policy_type = ?,
       owner_id = ?,
       status = ?,
       current_version_id = ?,
       review_date = ?,
       effective_date = ?,
       expiry_date = ?
     WHERE id = ? AND tenant_id = ? AND deleted_at IS NULL`,
    [
      nextTitle,
      nextDescription,
      nextType,
      nextOwner,
      targetStatus,
      targetCurrentVersionId,
      nextReviewDate,
      nextEffectiveDate,
      nextExpiryDate,
      id,
      tenant_id,
    ]
  );

  await recordPolicyHistory(pool, {
    tenant_id,
    policy_id: Number(id),
    action: targetStatus === 'ARCHIVED' && existing.status !== 'ARCHIVED' ? 'POLICY_ARCHIVED' : 'POLICY_UPDATED',
    from_status: existing.status,
    to_status: targetStatus,
    performed_by: acting_user_id || existing.owner_id,
    comments: updateData.comments || 'Policy metadata updated',
  });

  await logSystemEvent(
    tenant_id,
    acting_user_id || existing.owner_id,
    null,
    'UPDATE_POLICY',
    'POLICY',
    'POLICY',
    Number(id),
    { from_status: existing.status, to_status: targetStatus },
    reqContext
  );

  return getPolicyById(id, tenant_id);
}

async function deletePolicy(id, tenant_id, acting_user_id = null, reqContext = {}) {
  const [result] = await pool.query(
    `UPDATE policies
     SET deleted_at = CURRENT_TIMESTAMP
     WHERE id = ? AND tenant_id = ? AND deleted_at IS NULL`,
    [id, tenant_id]
  );
  if (result.affectedRows > 0 && acting_user_id) {
    await logSystemEvent(
      tenant_id,
      acting_user_id,
      null,
      'DELETE_POLICY',
      'POLICY',
      'POLICY',
      Number(id),
      null,
      reqContext
    );
  }
  return result.affectedRows > 0;
}

// ==========================================
// POLICY LIFECYCLE APPROVAL WORKFLOW
// Draft -> Submitted for Review -> Under Review -> Approved / Rejected -> Published
// ==========================================

async function submitPolicyForReview(
  policyId,
  actingUserId,
  tenantId,
  { reviewer_id = null, approver_id = null, comments = null, reqContext = {} } = {}
) {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const policy = await getPolicyById(policyId, tenantId, connection);
    if (!policy) {
      const err = new Error('Policy not found or deleted');
      err.status = 404;
      throw err;
    }

    if (!['DRAFT', 'REJECTED'].includes(policy.status)) {
      const err = new Error(`Cannot submit policy for review from status "${policy.status}". Must be DRAFT or REJECTED.`);
      err.status = 400;
      throw err;
    }

    if (reviewer_id) {
      const validReviewer = await checkUserInTenant(reviewer_id, tenantId, connection);
      if (!validReviewer) {
        const err = new Error('Invalid reviewer_id: user does not belong to this tenant');
        err.status = 400;
        throw err;
      }
    }

    if (approver_id) {
      const validApprover = await checkUserInTenant(approver_id, tenantId, connection);
      if (!validApprover) {
        const err = new Error('Invalid approver_id: user does not belong to this tenant');
        err.status = 400;
        throw err;
      }
    }

    const cleanComment = normalizeOptionalText(comments);

    await connection.query(
      `UPDATE policies
       SET status = 'SUBMITTED_FOR_REVIEW',
           submitted_by = ?,
           submitted_at = CURRENT_TIMESTAMP,
           reviewer_id = COALESCE(?, reviewer_id),
           approver_id = COALESCE(?, approver_id),
           review_comments = COALESCE(?, review_comments),
           rejection_reason = NULL
       WHERE id = ? AND tenant_id = ?`,
      [actingUserId, reviewer_id || null, approver_id || null, cleanComment, policyId, tenantId]
    );

    // Sync latest unapproved version if present
    const [latestVer] = await connection.query(
      `SELECT id FROM policy_versions
       WHERE policy_id = ? AND tenant_id = ? AND deleted_at IS NULL AND status IN ('DRAFT','REJECTED')
       ORDER BY version_number DESC LIMIT 1`,
      [policyId, tenantId]
    );

    let versionId = policy.current_version_id || null;
    if (latestVer.length > 0) {
      versionId = latestVer[0].id;
      await connection.query(
        `UPDATE policy_versions
         SET status = 'SUBMITTED_FOR_REVIEW',
             submitted_by = ?,
             submitted_at = CURRENT_TIMESTAMP
         WHERE id = ? AND tenant_id = ?`,
        [actingUserId, versionId, tenantId]
      );
    }

    await recordPolicyHistory(connection, {
      tenant_id: tenantId,
      policy_id: Number(policyId),
      version_id: versionId,
      action: 'SUBMITTED_FOR_REVIEW',
      from_status: policy.status,
      to_status: 'SUBMITTED_FOR_REVIEW',
      performed_by: actingUserId,
      assigned_reviewer_id: reviewer_id || policy.reviewer_id || null,
      assigned_approver_id: approver_id || policy.approver_id || null,
      comments: cleanComment || 'Submitted for review',
    });

    const targetReviewer = reviewer_id || policy.reviewer_id;
    if (targetReviewer) {
      await createNotification(
        {
          tenant_id: tenantId,
          user_id: targetReviewer,
          title: `Policy Review Requested: ${policy.policy_code}`,
          message: `"${policy.title}" was submitted for your review.`,
          module: 'POLICY',
          entity_type: 'POLICY',
          entity_id: Number(policyId),
        },
        connection
      );
    }

    await connection.commit();
    await logSystemEvent(
      tenantId,
      actingUserId,
      null,
      'SUBMIT_POLICY_FOR_REVIEW',
      'POLICY',
      'POLICY',
      Number(policyId),
      { from: policy.status, reviewer_id: targetReviewer },
      reqContext
    );

    return getPolicyById(policyId, tenantId);
  } catch (err) {
    await connection.rollback();
    throw err;
  } finally {
    connection.release();
  }
}

async function startPolicyReview(
  policyId,
  actingUserId,
  tenantId,
  { comments = null, approver_id = null, reqContext = {} } = {}
) {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const policy = await getPolicyById(policyId, tenantId, connection);
    if (!policy) {
      const err = new Error('Policy not found or deleted');
      err.status = 404;
      throw err;
    }

    if (policy.status !== 'SUBMITTED_FOR_REVIEW') {
      const err = new Error(
        `Cannot move policy to UNDER_REVIEW from status "${policy.status}". Submit for review first.`
      );
      err.status = 400;
      throw err;
    }

    if (approver_id) {
      const validApprover = await checkUserInTenant(approver_id, tenantId, connection);
      if (!validApprover) {
        const err = new Error('Invalid approver_id: user does not belong to this tenant');
        err.status = 400;
        throw err;
      }
    }

    const cleanComment = normalizeOptionalText(comments);

    await connection.query(
      `UPDATE policies
       SET status = 'UNDER_REVIEW',
           reviewer_id = COALESCE(reviewer_id, ?),
           reviewed_at = CURRENT_TIMESTAMP,
           review_comments = COALESCE(?, review_comments),
           approver_id = COALESCE(?, approver_id)
       WHERE id = ? AND tenant_id = ?`,
      [actingUserId, cleanComment, approver_id || null, policyId, tenantId]
    );

    const [latestVer] = await connection.query(
      `SELECT id FROM policy_versions
       WHERE policy_id = ? AND tenant_id = ? AND deleted_at IS NULL AND status IN ('DRAFT','SUBMITTED_FOR_REVIEW')
       ORDER BY version_number DESC LIMIT 1`,
      [policyId, tenantId]
    );

    let versionId = policy.current_version_id || null;
    if (latestVer.length > 0) {
      versionId = latestVer[0].id;
      await connection.query(
        `UPDATE policy_versions
         SET status = 'UNDER_REVIEW',
             reviewed_by = COALESCE(reviewed_by, ?),
             reviewer_id = COALESCE(reviewer_id, ?),
             reviewed_at = CURRENT_TIMESTAMP,
             review_comments = COALESCE(?, review_comments)
         WHERE id = ? AND tenant_id = ?`,
        [actingUserId, actingUserId, cleanComment, versionId, tenantId]
      );
    }

    await recordPolicyHistory(connection, {
      tenant_id: tenantId,
      policy_id: Number(policyId),
      version_id: versionId,
      action: 'UNDER_REVIEW',
      from_status: policy.status,
      to_status: 'UNDER_REVIEW',
      performed_by: actingUserId,
      assigned_reviewer_id: policy.reviewer_id || actingUserId,
      assigned_approver_id: approver_id || policy.approver_id || null,
      comments: cleanComment || 'Policy review started',
    });

    await connection.commit();
    await logSystemEvent(
      tenantId,
      actingUserId,
      null,
      'START_POLICY_REVIEW',
      'POLICY',
      'POLICY',
      Number(policyId),
      null,
      reqContext
    );

    return getPolicyById(policyId, tenantId);
  } catch (err) {
    await connection.rollback();
    throw err;
  } finally {
    connection.release();
  }
}

async function approvePolicy(
  policyId,
  actingUserId,
  tenantId,
  { approval_comments = null, set_current_version_id = null, reqContext = {} } = {}
) {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const policy = await getPolicyById(policyId, tenantId, connection);
    if (!policy) {
      const err = new Error('Policy not found or deleted');
      err.status = 404;
      throw err;
    }

    if (!['SUBMITTED_FOR_REVIEW', 'UNDER_REVIEW'].includes(policy.status)) {
      const err = new Error(
        `Cannot approve policy from status "${policy.status}". Must be SUBMITTED_FOR_REVIEW or UNDER_REVIEW.`
      );
      err.status = 400;
      throw err;
    }

    let versionIdToSet = set_current_version_id || policy.current_version_id || null;
    if (set_current_version_id) {
      const [verRows] = await connection.query(
        `SELECT id FROM policy_versions WHERE id = ? AND policy_id = ? AND tenant_id = ? AND deleted_at IS NULL`,
        [set_current_version_id, policyId, tenantId]
      );
      if (verRows.length === 0) {
        const err = new Error('Specified version does not belong to this policy');
        err.status = 400;
        throw err;
      }
    } else {
      const [latestVer] = await connection.query(
        `SELECT id FROM policy_versions WHERE policy_id = ? AND tenant_id = ? AND deleted_at IS NULL ORDER BY version_number DESC LIMIT 1`,
        [policyId, tenantId]
      );
      if (latestVer.length > 0) {
        versionIdToSet = latestVer[0].id;
      }
    }

    const cleanComment = normalizeOptionalText(approval_comments);

    await connection.query(
      `UPDATE policies
       SET status = 'APPROVED',
           approver_id = ?,
           approved_at = CURRENT_TIMESTAMP,
           approval_comments = COALESCE(?, approval_comments),
           current_version_id = COALESCE(?, current_version_id),
           rejection_reason = NULL
       WHERE id = ? AND tenant_id = ?`,
      [actingUserId, cleanComment, versionIdToSet, policyId, tenantId]
    );

    if (versionIdToSet) {
      await connection.query(
        `UPDATE policy_versions
         SET status = 'APPROVED',
             approved_by = ?,
             approved_at = CURRENT_TIMESTAMP,
             approval_comments = COALESCE(?, approval_comments)
         WHERE id = ? AND tenant_id = ?`,
        [actingUserId, cleanComment, versionIdToSet, tenantId]
      );
    }

    await recordPolicyHistory(connection, {
      tenant_id: tenantId,
      policy_id: Number(policyId),
      version_id: versionIdToSet,
      action: 'APPROVED',
      from_status: policy.status,
      to_status: 'APPROVED',
      performed_by: actingUserId,
      assigned_approver_id: actingUserId,
      comments: cleanComment || 'Policy approved',
    });

    await createNotification(
      {
        tenant_id: tenantId,
        user_id: policy.owner_id,
        title: `Policy Approved: ${policy.policy_code}`,
        message: `"${policy.title}" was approved and is ready to publish.`,
        module: 'POLICY',
        entity_type: 'POLICY',
        entity_id: Number(policyId),
      },
      connection
    );

    await connection.commit();
    await logSystemEvent(
      tenantId,
      actingUserId,
      null,
      'APPROVE_POLICY',
      'POLICY',
      'POLICY',
      Number(policyId),
      { from: policy.status, versionId: versionIdToSet },
      reqContext
    );

    return getPolicyById(policyId, tenantId);
  } catch (err) {
    await connection.rollback();
    throw err;
  } finally {
    connection.release();
  }
}

async function rejectPolicy(
  policyId,
  actingUserId,
  tenantId,
  { rejection_reason = '', comments = null, reqContext = {} } = {}
) {
  const cleanReason = normalizeOptionalText(rejection_reason) || normalizeOptionalText(comments);
  if (!cleanReason) {
    const err = new Error('Rejection reason is required when rejecting a policy');
    err.status = 400;
    throw err;
  }

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const policy = await getPolicyById(policyId, tenantId, connection);
    if (!policy) {
      const err = new Error('Policy not found or deleted');
      err.status = 404;
      throw err;
    }

    if (!['SUBMITTED_FOR_REVIEW', 'UNDER_REVIEW'].includes(policy.status)) {
      const err = new Error(
        `Cannot reject policy from status "${policy.status}". Must be SUBMITTED_FOR_REVIEW or UNDER_REVIEW.`
      );
      err.status = 400;
      throw err;
    }

    await connection.query(
      `UPDATE policies
       SET status = 'REJECTED',
           rejected_by = ?,
           rejected_at = CURRENT_TIMESTAMP,
           rejection_reason = ?
       WHERE id = ? AND tenant_id = ?`,
      [actingUserId, cleanReason, policyId, tenantId]
    );

    const [latestVer] = await connection.query(
      `SELECT id FROM policy_versions
       WHERE policy_id = ? AND tenant_id = ? AND deleted_at IS NULL AND status IN ('DRAFT','SUBMITTED_FOR_REVIEW','UNDER_REVIEW')
       ORDER BY version_number DESC LIMIT 1`,
      [policyId, tenantId]
    );

    let versionId = policy.current_version_id || null;
    if (latestVer.length > 0) {
      versionId = latestVer[0].id;
      await connection.query(
        `UPDATE policy_versions
         SET status = 'REJECTED',
             rejected_by = ?,
             rejected_at = CURRENT_TIMESTAMP,
             rejection_reason = ?
         WHERE id = ? AND tenant_id = ?`,
        [actingUserId, cleanReason, versionId, tenantId]
      );
    }

    await recordPolicyHistory(connection, {
      tenant_id: tenantId,
      policy_id: Number(policyId),
      version_id: versionId,
      action: 'REJECTED',
      from_status: policy.status,
      to_status: 'REJECTED',
      performed_by: actingUserId,
      comments: cleanReason,
    });

    await createNotification(
      {
        tenant_id: tenantId,
        user_id: policy.owner_id,
        title: `Policy Rejected: ${policy.policy_code}`,
        message: `"${policy.title}" was rejected: ${cleanReason}`,
        module: 'POLICY',
        entity_type: 'POLICY',
        entity_id: Number(policyId),
      },
      connection
    );

    await connection.commit();
    await logSystemEvent(
      tenantId,
      actingUserId,
      null,
      'REJECT_POLICY',
      'POLICY',
      'POLICY',
      Number(policyId),
      { from: policy.status, reason: cleanReason },
      reqContext
    );

    return getPolicyById(policyId, tenantId);
  } catch (err) {
    await connection.rollback();
    throw err;
  } finally {
    connection.release();
  }
}

async function publishPolicy(
  policyId,
  actingUserId,
  tenantId,
  { comments = null, effective_date = undefined, reqContext = {} } = {}
) {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const policy = await getPolicyById(policyId, tenantId, connection);
    if (!policy) {
      const err = new Error('Policy not found or deleted');
      err.status = 404;
      throw err;
    }

    if (policy.status !== 'APPROVED') {
      const err = new Error(`Cannot publish policy from status "${policy.status}". Policy must be APPROVED first.`);
      err.status = 400;
      throw err;
    }

    let targetVersionId = policy.current_version_id;
    if (!targetVersionId) {
      const [approvedVers] = await connection.query(
        `SELECT id FROM policy_versions
         WHERE policy_id = ? AND tenant_id = ? AND deleted_at IS NULL AND (approved_at IS NOT NULL OR approved_by IS NOT NULL)
         ORDER BY version_number DESC LIMIT 1`,
        [policyId, tenantId]
      );
      if (approvedVers.length > 0) {
        targetVersionId = approvedVers[0].id;
      }
    }

    if (!targetVersionId) {
      const err = new Error('Cannot publish policy without an approved version');
      err.status = 400;
      throw err;
    }

    const [vRows] = await connection.query(
      `SELECT id, approved_at, approved_by FROM policy_versions
       WHERE id = ? AND policy_id = ? AND tenant_id = ? AND deleted_at IS NULL`,
      [targetVersionId, policyId, tenantId]
    );
    if (vRows.length === 0 || (!vRows[0].approved_at && !vRows[0].approved_by)) {
      const err = new Error('Referenced policy version has not been approved');
      err.status = 400;
      throw err;
    }

    const normEff = normalizeOptionalDateInput(effective_date, 'effective_date');

    await connection.query(
      `UPDATE policies
       SET status = 'PUBLISHED',
           current_version_id = ?,
           published_by = ?,
           published_at = CURRENT_TIMESTAMP,
           effective_date = COALESCE(?, effective_date, CURDATE())
       WHERE id = ? AND tenant_id = ?`,
      [targetVersionId, actingUserId, normEff ?? null, policyId, tenantId]
    );

    await connection.query(
      `UPDATE policy_versions
       SET status = 'PUBLISHED',
           published_at = COALESCE(published_at, CURRENT_TIMESTAMP)
       WHERE id = ? AND tenant_id = ?`,
      [targetVersionId, tenantId]
    );

    await recordPolicyHistory(connection, {
      tenant_id: tenantId,
      policy_id: Number(policyId),
      version_id: targetVersionId,
      action: 'PUBLISHED',
      from_status: policy.status,
      to_status: 'PUBLISHED',
      performed_by: actingUserId,
      comments: normalizeOptionalText(comments) || 'Policy published cleanly to organization',
    });

    await createNotification(
      {
        tenant_id: tenantId,
        user_id: policy.owner_id,
        title: `Policy Published: ${policy.policy_code}`,
        message: `"${policy.title}" is now published.`,
        module: 'POLICY',
        entity_type: 'POLICY',
        entity_id: Number(policyId),
      },
      connection
    );

    await connection.commit();
    await logSystemEvent(
      tenantId,
      actingUserId,
      null,
      'PUBLISH_POLICY',
      'POLICY',
      'POLICY',
      Number(policyId),
      { versionId: targetVersionId },
      reqContext
    );

    return getPolicyById(policyId, tenantId);
  } catch (err) {
    await connection.rollback();
    throw err;
  } finally {
    connection.release();
  }
}

// ==========================================
// POLICY VERSIONS (APPEND-ONLY & IMMUTABLE WHEN APPROVED/PUBLISHED)
// ==========================================

async function createPolicyVersion({
  tenant_id,
  policy_id,
  version_number,
  version_label = '1.0',
  content,
  change_summary = null,
  created_by,
  reqContext = {},
}) {
  const policy = await getPolicyById(policy_id, tenant_id);
  if (!policy) {
    const err = new Error('Parent policy not found or deleted');
    err.status = 404;
    throw err;
  }

  if (policy.status === 'ARCHIVED') {
    const err = new Error('Cannot create new version for an archived policy');
    err.status = 400;
    throw err;
  }

  const userValid = await checkUserInTenant(created_by, tenant_id);
  if (!userValid) {
    const err = new Error('Invalid created_by: user does not exist or does not belong to specified tenant');
    err.status = 400;
    throw err;
  }

  const numVer = Number(version_number);
  if (Number.isNaN(numVer) || numVer <= 0 || !Number.isInteger(numVer)) {
    const err = new Error('Invalid version_number: must be a positive integer');
    err.status = 400;
    throw err;
  }

  const [dupRows] = await pool.query(
    `SELECT id FROM policy_versions WHERE tenant_id = ? AND policy_id = ? AND version_number = ? AND deleted_at IS NULL`,
    [tenant_id, policy_id, numVer]
  );
  if (dupRows.length > 0) {
    const err = new Error(`Version number ${numVer} already exists for this policy`);
    err.status = 409;
    throw err;
  }

  const [result] = await pool.query(
    `INSERT INTO policy_versions (
      tenant_id,
      policy_id,
      version_number,
      version_label,
      content,
      change_summary,
      status,
      created_by
    ) VALUES (?, ?, ?, ?, ?, ?, 'DRAFT', ?)`,
    [
      tenant_id,
      policy_id,
      numVer,
      String(version_label || `${numVer}.0`).trim(),
      content,
      normalizeOptionalText(change_summary) ?? null,
      created_by,
    ]
  );

  const versionId = result.insertId;
  await recordPolicyHistory(pool, {
    tenant_id,
    policy_id: Number(policy_id),
    version_id: versionId,
    action: 'VERSION_CREATED',
    to_status: 'DRAFT',
    performed_by: created_by,
    comments: normalizeOptionalText(change_summary) || `Created policy version ${version_label || numVer}`,
  });

  await logSystemEvent(
    tenant_id,
    created_by,
    null,
    'CREATE_POLICY_VERSION',
    'POLICY',
    'POLICY_VERSION',
    versionId,
    { policy_id, version_number: numVer, version_label },
    reqContext
  );

  return getPolicyVersionById(versionId, tenant_id);
}

async function updatePolicyVersion(versionId, updateData, actingUserId, tenantId) {
  const existing = await getPolicyVersionById(versionId, tenantId);
  if (!existing) {
    const err = new Error('Policy version not found or deleted');
    err.status = 404;
    throw err;
  }

  if (existing.published_at || existing.approved_at || ['APPROVED', 'PUBLISHED'].includes(existing.status)) {
    const err = new Error(
      'Immutable version: approved or published policy versions cannot be overwritten. Create a new version instead.'
    );
    err.status = 400;
    throw err;
  }

  const nextLabel = updateData.version_label !== undefined
    ? String(updateData.version_label).trim()
    : existing.version_label;
  const nextContent = updateData.content !== undefined ? String(updateData.content) : existing.content;
  if (!nextContent.trim()) {
    const err = new Error('Policy version content cannot be empty');
    err.status = 400;
    throw err;
  }
  const nextSummary = updateData.change_summary !== undefined
    ? normalizeOptionalText(updateData.change_summary)
    : existing.change_summary;

  await pool.query(
    `UPDATE policy_versions
     SET version_label = ?, content = ?, change_summary = ?
     WHERE id = ? AND tenant_id = ? AND deleted_at IS NULL`,
    [nextLabel, nextContent, nextSummary, versionId, tenantId]
  );

  await recordPolicyHistory(pool, {
    tenant_id: tenantId,
    policy_id: existing.policy_id,
    version_id: Number(versionId),
    action: 'VERSION_UPDATED',
    from_status: existing.status,
    to_status: existing.status,
    performed_by: actingUserId,
    comments: nextSummary || 'Draft version updated',
  });

  return getPolicyVersionById(versionId, tenantId);
}

async function getPolicyVersions(policy_id, tenant_id) {
  const policy = await getPolicyById(policy_id, tenant_id);
  if (!policy) {
    const err = new Error('Parent policy not found or deleted');
    err.status = 404;
    throw err;
  }

  const query = `
    SELECT
      v.id,
      v.tenant_id,
      v.policy_id,
      v.version_number,
      v.version_label,
      v.content,
      v.change_summary,
      v.status,
      v.created_by,
      CONCAT(c_u.first_name, ' ', c_u.last_name) AS created_by_name,
      c_u.email AS created_by_email,
      v.reviewed_by,
      CONCAT(r_u.first_name, ' ', r_u.last_name) AS reviewed_by_name,
      v.reviewed_at,
      v.review_comments,
      v.approved_by,
      CONCAT(a_u.first_name, ' ', a_u.last_name) AS approved_by_name,
      v.approved_at,
      v.approval_comments,
      v.rejected_by,
      v.rejected_at,
      v.rejection_reason,
      v.published_at,
      v.created_at,
      v.updated_at
    FROM policy_versions v
    JOIN users c_u ON v.created_by = c_u.id AND c_u.deleted_at IS NULL
    LEFT JOIN users r_u ON v.reviewed_by = r_u.id AND r_u.deleted_at IS NULL
    LEFT JOIN users a_u ON v.approved_by = a_u.id AND a_u.deleted_at IS NULL
    WHERE v.policy_id = ? AND v.tenant_id = ? AND v.deleted_at IS NULL
    ORDER BY v.version_number DESC
  `;

  const [rows] = await pool.query(query, [policy_id, tenant_id]);
  return rows;
}

async function getPolicyVersionById(id, tenant_id) {
  const query = `
    SELECT
      v.id,
      v.tenant_id,
      v.policy_id,
      p.policy_code,
      p.title AS policy_title,
      p.status AS policy_status,
      v.version_number,
      v.version_label,
      v.content,
      v.change_summary,
      v.status,
      v.created_by,
      CONCAT(c_u.first_name, ' ', c_u.last_name) AS created_by_name,
      c_u.email AS created_by_email,
      v.reviewed_by,
      CONCAT(r_u.first_name, ' ', r_u.last_name) AS reviewed_by_name,
      v.reviewed_at,
      v.review_comments,
      v.approved_by,
      CONCAT(a_u.first_name, ' ', a_u.last_name) AS approved_by_name,
      v.approved_at,
      v.approval_comments,
      v.rejected_by,
      v.rejected_at,
      v.rejection_reason,
      v.published_at,
      v.created_at,
      v.updated_at
    FROM policy_versions v
    JOIN policies p ON v.policy_id = p.id AND p.deleted_at IS NULL
    JOIN users c_u ON v.created_by = c_u.id AND c_u.deleted_at IS NULL
    LEFT JOIN users r_u ON v.reviewed_by = r_u.id AND r_u.deleted_at IS NULL
    LEFT JOIN users a_u ON v.approved_by = a_u.id AND a_u.deleted_at IS NULL
    WHERE v.id = ? AND v.tenant_id = ? AND v.deleted_at IS NULL
  `;

  const [rows] = await pool.query(query, [id, tenant_id]);
  return rows.length ? rows[0] : null;
}

async function reviewPolicyVersion(id, reviewer_id, tenant_id, review_comments = null) {
  const version = await getPolicyVersionById(id, tenant_id);
  if (!version) {
    const err = new Error('Policy version not found or deleted');
    err.status = 404;
    throw err;
  }

  const userValid = await checkUserInTenant(reviewer_id, tenant_id);
  if (!userValid) {
    const err = new Error('Invalid reviewer_id: user does not exist or does not belong to specified tenant');
    err.status = 400;
    throw err;
  }

  const cleanComment = normalizeOptionalText(review_comments);
  await pool.query(
    `UPDATE policy_versions
     SET reviewed_by = ?,
         reviewer_id = ?,
         reviewed_at = CURRENT_TIMESTAMP,
         review_comments = COALESCE(?, review_comments),
         status = 'UNDER_REVIEW'
     WHERE id = ? AND tenant_id = ? AND deleted_at IS NULL`,
    [reviewer_id, reviewer_id, cleanComment, id, tenant_id]
  );

  await pool.query(
    `UPDATE policies
     SET reviewer_id = COALESCE(reviewer_id, ?),
         reviewed_at = CURRENT_TIMESTAMP,
         status = CASE WHEN status IN ('DRAFT','SUBMITTED_FOR_REVIEW','REJECTED') THEN 'UNDER_REVIEW' ELSE status END
     WHERE id = ? AND tenant_id = ?`,
    [reviewer_id, version.policy_id, tenant_id]
  );

  await recordPolicyHistory(pool, {
    tenant_id,
    policy_id: version.policy_id,
    version_id: Number(id),
    action: 'UNDER_REVIEW',
    from_status: version.status || 'DRAFT',
    to_status: 'UNDER_REVIEW',
    performed_by: reviewer_id,
    assigned_reviewer_id: reviewer_id,
    comments: cleanComment || `Version v${version.version_label} reviewed`,
  });

  return getPolicyVersionById(id, tenant_id);
}

async function approvePolicyVersion(id, approver_id, tenant_id, set_as_current = true, approval_comments = null) {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();

    const version = await getPolicyVersionById(id, tenant_id);
    if (!version) {
      const err = new Error('Policy version not found or deleted');
      err.status = 404;
      throw err;
    }

    if (!version.reviewed_at && version.status !== 'UNDER_REVIEW') {
      const err = new Error('Policy version must be reviewed before approval');
      err.status = 400;
      throw err;
    }

    const userValid = await checkUserInTenant(approver_id, tenant_id, connection);
    if (!userValid) {
      const err = new Error('Invalid approver_id: user does not exist or does not belong to specified tenant');
      err.status = 400;
      throw err;
    }

    const cleanComment = normalizeOptionalText(approval_comments);

    await connection.query(
      `UPDATE policy_versions
       SET approved_by = ?,
           approved_at = CURRENT_TIMESTAMP,
           approval_comments = COALESCE(?, approval_comments),
           status = 'APPROVED'
       WHERE id = ? AND tenant_id = ? AND deleted_at IS NULL`,
      [approver_id, cleanComment, id, tenant_id]
    );

    if (set_as_current) {
      await connection.query(
        `UPDATE policies
         SET current_version_id = ?,
             status = 'APPROVED',
             approver_id = ?,
             approved_at = CURRENT_TIMESTAMP,
             approval_comments = COALESCE(?, approval_comments)
         WHERE id = ? AND tenant_id = ? AND deleted_at IS NULL`,
        [id, approver_id, cleanComment, version.policy_id, tenant_id]
      );
    }

    await recordPolicyHistory(connection, {
      tenant_id,
      policy_id: version.policy_id,
      version_id: Number(id),
      action: 'APPROVED',
      from_status: version.status || 'UNDER_REVIEW',
      to_status: 'APPROVED',
      performed_by: approver_id,
      assigned_approver_id: approver_id,
      comments: cleanComment || `Version v${version.version_label} approved`,
    });

    await connection.commit();
    return getPolicyVersionById(id, tenant_id);
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

// ==========================================
// POLICY DOCUMENT UPLOAD / DOWNLOAD / DELETE
// ==========================================

async function uploadPolicyDocument({ tenantId, policyId, versionId = null, file, uploadedBy, reqContext = {} }) {
  const policy = await getPolicyById(policyId, tenantId);
  if (!policy) {
    const err = new Error('Policy not found or deleted');
    err.status = 404;
    throw err;
  }

  if (policy.status === 'ARCHIVED') {
    const err = new Error('Cannot attach documents to an archived policy');
    err.status = 400;
    throw err;
  }

  let validatedVersionId = null;
  if (versionId !== null && versionId !== undefined && String(versionId).trim() !== '') {
    const [verRows] = await pool.query(
      `SELECT id FROM policy_versions WHERE id = ? AND policy_id = ? AND tenant_id = ? AND deleted_at IS NULL`,
      [Number(versionId), policyId, tenantId]
    );
    if (verRows.length === 0) {
      const err = new Error('Invalid version_id for this policy');
      err.status = 400;
      throw err;
    }
    validatedVersionId = Number(versionId);
  }

  const stored = persistUploadedFile({
    file,
    category: 'policies',
    tenantId,
    rules: POLICY_DOC_RULES,
  });

  const [res] = await pool.query(
    `INSERT INTO policy_documents
     (tenant_id, policy_id, version_id, original_file_name, stored_file_name, storage_path, mime_type, file_extension, file_size_bytes, checksum_sha256, uploaded_by)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      tenantId,
      Number(policyId),
      validatedVersionId,
      stored.originalFileName,
      stored.storedFileName,
      stored.storagePath,
      stored.mimeType,
      stored.fileExtension,
      stored.fileSizeBytes,
      stored.checksumSha256,
      uploadedBy,
    ]
  );

  const docId = res.insertId;

  await recordPolicyHistory(pool, {
    tenant_id: tenantId,
    policy_id: Number(policyId),
    version_id: validatedVersionId,
    action: 'DOCUMENT_UPLOADED',
    performed_by: uploadedBy,
    comments: `Uploaded "${stored.originalFileName}" (${stored.fileSizeBytes} bytes)`,
  });

  await logSystemEvent(
    tenantId,
    uploadedBy,
    null,
    'UPLOAD_POLICY_DOCUMENT',
    'POLICY',
    'POLICY_DOCUMENT',
    docId,
    { policy_id: Number(policyId), file_name: stored.originalFileName },
    reqContext
  );

  const [rows] = await pool.query(
    `SELECT pd.*, CONCAT(u.first_name, ' ', u.last_name) AS uploaded_by_name, u.email AS uploaded_by_email, pv.version_label
     FROM policy_documents pd
     LEFT JOIN users u ON pd.uploaded_by = u.id
     LEFT JOIN policy_versions pv ON pd.version_id = pv.id
     WHERE pd.id = ? AND pd.tenant_id = ?`,
    [docId, tenantId]
  );
  return rows[0];
}

async function getPolicyDocuments(policyId, tenantId) {
  const policy = await getPolicyById(policyId, tenantId);
  if (!policy) {
    const err = new Error('Policy not found or deleted');
    err.status = 404;
    throw err;
  }

  const [rows] = await pool.query(
    `SELECT
       pd.id,
       pd.tenant_id,
       pd.policy_id,
       pd.version_id,
       pv.version_label,
       pd.original_file_name,
       pd.mime_type,
       pd.file_extension,
       pd.file_size_bytes,
       pd.checksum_sha256,
       pd.uploaded_by,
       CONCAT(u.first_name, ' ', u.last_name) AS uploaded_by_name,
       u.email AS uploaded_by_email,
       pd.created_at
     FROM policy_documents pd
     LEFT JOIN users u ON pd.uploaded_by = u.id
     LEFT JOIN policy_versions pv ON pd.version_id = pv.id AND pv.deleted_at IS NULL
     WHERE pd.policy_id = ? AND pd.tenant_id = ? AND pd.deleted_at IS NULL
     ORDER BY pd.id DESC`,
    [policyId, tenantId]
  );
  return rows;
}

async function getPolicyDocumentForDownload(policyId, docId, actingUserId, tenantId, reqContext = {}) {
  const [rows] = await pool.query(
    `SELECT * FROM policy_documents
     WHERE id = ? AND policy_id = ? AND tenant_id = ? AND deleted_at IS NULL`,
    [docId, policyId, tenantId]
  );
  if (rows.length === 0) {
    const err = new Error('Policy document not found');
    err.status = 404;
    throw err;
  }

  const doc = rows[0];
  const absolutePath = resolveSafeStoragePath(doc.storage_path);
  if (!absolutePath) {
    const err = new Error('Invalid document path');
    err.status = 400;
    throw err;
  }

  await logSystemEvent(
    tenantId,
    actingUserId,
    null,
    'DOWNLOAD_POLICY_DOCUMENT',
    'POLICY',
    'POLICY_DOCUMENT',
    Number(docId),
    { policy_id: Number(policyId), file_name: doc.original_file_name },
    reqContext
  );

  return { doc, absolutePath };
}

async function deletePolicyDocument(policyId, docId, actingUserId, tenantId, reqContext = {}) {
  const policy = await getPolicyById(policyId, tenantId);
  if (!policy) {
    const err = new Error('Policy not found or deleted');
    err.status = 404;
    throw err;
  }

  if (policy.status === 'ARCHIVED') {
    const err = new Error('Cannot remove documents from an archived policy');
    err.status = 400;
    throw err;
  }

  const [rows] = await pool.query(
    `SELECT * FROM policy_documents WHERE id = ? AND policy_id = ? AND tenant_id = ? AND deleted_at IS NULL`,
    [docId, policyId, tenantId]
  );
  if (rows.length === 0) {
    const err = new Error('Policy document not found');
    err.status = 404;
    throw err;
  }

  const doc = rows[0];
  await pool.query(
    `UPDATE policy_documents SET deleted_at = CURRENT_TIMESTAMP WHERE id = ? AND tenant_id = ?`,
    [docId, tenantId]
  );
  removeStoredFile(doc.storage_path);

  await recordPolicyHistory(pool, {
    tenant_id: tenantId,
    policy_id: Number(policyId),
    version_id: doc.version_id,
    action: 'DOCUMENT_DELETED',
    performed_by: actingUserId,
    comments: `Removed document "${doc.original_file_name}"`,
  });

  await logSystemEvent(
    tenantId,
    actingUserId,
    null,
    'DELETE_POLICY_DOCUMENT',
    'POLICY',
    'POLICY_DOCUMENT',
    Number(docId),
    { file_name: doc.original_file_name },
    reqContext
  );

  return true;
}

async function getPolicyAuditHistory(policyId, tenantId) {
  const policy = await getPolicyById(policyId, tenantId);
  if (!policy) {
    const err = new Error('Policy not found or deleted');
    err.status = 404;
    throw err;
  }

  const [rows] = await pool.query(
    `SELECT
       h.id,
       h.policy_id,
       h.version_id,
       pv.version_label,
       h.action,
       h.from_status,
       h.to_status,
       h.performed_by,
       CONCAT(p_u.first_name, ' ', p_u.last_name) AS performer_name,
       p_u.email AS performer_email,
       h.assigned_reviewer_id,
       CONCAT(rev_u.first_name, ' ', rev_u.last_name) AS assigned_reviewer_name,
       h.assigned_approver_id,
       CONCAT(app_u.first_name, ' ', app_u.last_name) AS assigned_approver_name,
       h.comments,
       h.created_at
     FROM policy_audit_history h
     LEFT JOIN policy_versions pv ON h.version_id = pv.id
     LEFT JOIN users p_u ON h.performed_by = p_u.id
     LEFT JOIN users rev_u ON h.assigned_reviewer_id = rev_u.id
     LEFT JOIN users app_u ON h.assigned_approver_id = app_u.id
     WHERE h.policy_id = ? AND h.tenant_id = ?
     ORDER BY h.id DESC`,
    [policyId, tenantId]
  );
  return rows;
}

module.exports = {
  VALID_POLICY_TYPES,
  VALID_POLICY_STATUSES,
  checkTenantExists,
  checkUserInTenant,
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
  createPolicyVersion,
  updatePolicyVersion,
  getPolicyVersions,
  getPolicyVersionById,
  reviewPolicyVersion,
  approvePolicyVersion,
  uploadPolicyDocument,
  getPolicyDocuments,
  getPolicyDocumentForDownload,
  deletePolicyDocument,
  getPolicyAuditHistory,
};
