const pool = require('../config/database');
const { logSystemEvent } = require('./systemAuditService');
const { createNotification } = require('./notificationService');
const {
  EVIDENCE_DOC_RULES,
  persistUploadedFile,
  resolveSafeStoragePath,
  removeStoredFile,
} = require('../utils/fileStorage');

const VALID_FRAMEWORKS = ['DPDP', 'GDPR', 'ISO_27001', 'SOC_2', 'INTERNAL'];
const VALID_CONTROL_STATUSES = ['COMPLIANT', 'AT_RISK', 'NON_COMPLIANT', 'NOT_TESTED'];
const VALID_AUTOMATION_RULES = [
  'ACTIVE_PRIVACY_POLICY',
  'CONSENT_PURPOSES_DEFINED',
  'DSR_SLA_HEALTH',
  'ROPA_RECORDS_PRESENT',
  'DATA_INVENTORY_MAPPED',
  'DPIA_NO_CRITICAL_OPEN',
  'INCIDENT_CONTAINMENT_HEALTH',
  'VENDOR_RISK_ASSESSED',
  'EVIDENCE_FRESHNESS_CHECK',
  'MANUAL',
];
const VALID_TASK_PRIORITIES = ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'];
const VALID_TASK_STATUSES = ['OPEN', 'IN_PROGRESS', 'COMPLETED', 'OVERDUE'];

function createHttpError(message, status = 400) {
  const err = new Error(message);
  err.status = status;
  return err;
}

function normalizeOptionalDate(value, fieldName = 'date') {
  if (value === undefined) return undefined;
  if (value === null) return null;
  const trimmed = String(value).trim();
  if (!trimmed) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(trimmed);
  if (!match) {
    throw createHttpError(`Invalid date format for ${fieldName}. Expected YYYY-MM-DD`, 400);
  }
  return `${match[1]}-${match[2]}-${match[3]}`;
}

function computeEvidenceFreshness(expiresAt, currentStatus) {
  if (currentStatus === 'REVOKED') return 'REVOKED';
  if (!expiresAt) return 'VALID';
  const expTime = new Date(expiresAt).getTime();
  if (Number.isNaN(expTime)) return 'VALID';
  const now = Date.now();
  const diffDays = (expTime - now) / (1000 * 60 * 60 * 24);
  if (diffDays < 0) return 'EXPIRED';
  if (diffDays <= 30) return 'EXPIRING_SOON';
  return 'VALID';
}

async function recordComplianceHistory(
  connection,
  { tenant_id, entity_type, entity_id, action, previous_status = null, new_status = null, performed_by = null, notes = null }
) {
  await connection.query(
    `INSERT INTO compliance_evidence_history
      (tenant_id, entity_type, entity_id, action, previous_status, new_status, performed_by, notes)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [tenant_id, entity_type, entity_id, action, previous_status, new_status, performed_by, notes]
  );
}

async function verifyTenantUser(connection, tenantId, userId, label = 'User') {
  if (!userId) return null;
  const [rows] = await connection.query(
    `SELECT id, CONCAT(first_name, ' ', last_name) AS full_name, email FROM users WHERE id = ? AND tenant_id = ?`,
    [Number(userId), tenantId]
  );
  if (rows.length === 0) {
    throw createHttpError(`${label} not found in tenant`, 404);
  }
  return rows[0];
}

async function evaluateControlRule(connection, tenantId, control) {
  const rule = control.automation_rule || 'MANUAL';

  // Sync mapped evidence freshness if any evidence is mapped
  const [mappedEvidence] = await connection.query(
    `SELECT ce.id, ce.expires_at, ce.status
     FROM control_evidence_mappings cem
     JOIN compliance_evidence ce ON ce.id = cem.evidence_id
     WHERE cem.control_id = ? AND cem.tenant_id = ? AND ce.deleted_at IS NULL`,
    [control.id, tenantId]
  );

  let validEvidenceCount = 0;
  let expiredEvidenceCount = 0;
  for (const ev of mappedEvidence) {
    const computed = computeEvidenceFreshness(ev.expires_at, ev.status);
    if (computed !== ev.status && ev.status !== 'REVOKED') {
      await connection.query(`UPDATE compliance_evidence SET status = ? WHERE id = ? AND tenant_id = ?`, [computed, ev.id, tenantId]);
    }
    if (computed === 'VALID' || computed === 'EXPIRING_SOON') validEvidenceCount += 1;
    if (computed === 'EXPIRED' || computed === 'REVOKED') expiredEvidenceCount += 1;
  }

  let status = control.status || 'NOT_TESTED';
  let details = '';

  if (rule === 'ACTIVE_PRIVACY_POLICY') {
    const [rows] = await connection.query(
      `SELECT COUNT(*) AS published_count
       FROM policies
       WHERE tenant_id = ? AND deleted_at IS NULL AND status = 'PUBLISHED'`,
      [tenantId]
    );
    const count = Number(rows[0]?.published_count || 0);
    if (count > 0) {
      status = expiredEvidenceCount > 0 && validEvidenceCount === 0 ? 'AT_RISK' : 'COMPLIANT';
      details = `${count} published policy record(s) found; ${validEvidenceCount} valid mapped evidence item(s).`;
    } else {
      status = 'NON_COMPLIANT';
      details = 'No published policy record found for tenant.';
    }
  } else if (rule === 'CONSENT_PURPOSES_DEFINED') {
    const [purposeRows] = await connection.query(
      `SELECT COUNT(*) AS active_purposes FROM consent_purposes WHERE tenant_id = ? AND status = 'ACTIVE' AND deleted_at IS NULL`,
      [tenantId]
    );
    const activePurposes = Number(purposeRows[0]?.active_purposes || 0);
    if (activePurposes > 0) {
      status = 'COMPLIANT';
      details = `${activePurposes} active processing purpose(s) configured for consent governance.`;
    } else {
      status = 'NON_COMPLIANT';
      details = 'No ACTIVE consent processing purposes configured.';
    }
  } else if (rule === 'DSR_SLA_HEALTH') {
    const [dsrRows] = await connection.query(
      `SELECT COUNT(*) AS overdue_count
       FROM data_subject_requests
       WHERE tenant_id = ? AND deleted_at IS NULL
         AND status NOT IN ('CLOSED', 'COMPLETED', 'REJECTED')
         AND due_at IS NOT NULL AND due_at < NOW()`,
      [tenantId]
    );
    const overdue = Number(dsrRows[0]?.overdue_count || 0);
    if (overdue === 0) {
      status = 'COMPLIANT';
      details = 'Zero overdue Data Subject / Principal Requests.';
    } else if (overdue <= 2) {
      status = 'AT_RISK';
      details = `${overdue} Data Subject Request(s) past SLA due date.`;
    } else {
      status = 'NON_COMPLIANT';
      details = `${overdue} Data Subject Requests past SLA due date.`;
    }
  } else if (rule === 'ROPA_RECORDS_PRESENT') {
    const [rows] = await connection.query(
      `SELECT COUNT(*) AS cnt FROM ropa_records WHERE tenant_id = ? AND deleted_at IS NULL`,
      [tenantId]
    );
    const cnt = Number(rows[0]?.cnt || 0);
    status = cnt > 0 ? 'COMPLIANT' : 'NON_COMPLIANT';
    details = `${cnt} RoPA processing activity record(s) maintained.`;
  } else if (rule === 'DATA_INVENTORY_MAPPED') {
    const [rows] = await connection.query(
      `SELECT COUNT(*) AS cnt FROM data_assets WHERE tenant_id = ? AND deleted_at IS NULL`,
      [tenantId]
    );
    const cnt = Number(rows[0]?.cnt || 0);
    status = cnt > 0 ? 'COMPLIANT' : 'NON_COMPLIANT';
    details = `${cnt} personal data asset(s) catalogued in Data Inventory.`;
  } else if (rule === 'DPIA_NO_CRITICAL_OPEN') {
    const [rows] = await connection.query(
      `SELECT COUNT(*) AS cnt
       FROM dpia_assessments
       WHERE tenant_id = ? AND deleted_at IS NULL
         AND risk_level IN ('HIGH', 'CRITICAL')
         AND status != 'APPROVED'`,
      [tenantId]
    );
    const cnt = Number(rows[0]?.cnt || 0);
    status = cnt === 0 ? 'COMPLIANT' : 'AT_RISK';
    details = cnt === 0 ? 'No unapproved HIGH/CRITICAL DPIAs.' : `${cnt} unapproved HIGH/CRITICAL DPIA(s) require mitigation.`;
  } else if (rule === 'INCIDENT_CONTAINMENT_HEALTH') {
    const [rows] = await connection.query(
      `SELECT COUNT(*) AS cnt
       FROM privacy_incidents
       WHERE tenant_id = ? AND deleted_at IS NULL
         AND severity IN ('HIGH', 'CRITICAL')
         AND status != 'CLOSED'`,
      [tenantId]
    );
    const cnt = Number(rows[0]?.cnt || 0);
    status = cnt === 0 ? 'COMPLIANT' : 'NON_COMPLIANT';
    details = cnt === 0 ? 'No open HIGH/CRITICAL privacy incidents.' : `${cnt} open HIGH/CRITICAL privacy incident(s) require closure.`;
  } else if (rule === 'VENDOR_RISK_ASSESSED') {
    const [rows] = await connection.query(
      `SELECT COUNT(*) AS total_v,
              SUM(CASE WHEN risk_classification IN ('HIGH','CRITICAL') THEN 1 ELSE 0 END) AS high_v
       FROM vendors WHERE tenant_id = ? AND deleted_at IS NULL`,
      [tenantId]
    );
    const totalV = Number(rows[0]?.total_v || 0);
    const highV = Number(rows[0]?.high_v || 0);
    if (totalV === 0) {
      status = 'AT_RISK';
      details = 'No third-party vendors registered for risk monitoring.';
    } else if (highV > 0 && validEvidenceCount === 0) {
      status = 'AT_RISK';
      details = `${highV} high/critical vendor(s) lack mapped assurance evidence.`;
    } else {
      status = 'COMPLIANT';
      details = `${totalV} vendor(s) tracked; ${validEvidenceCount} evidence artifact(s) mapped.`;
    }
  } else if (rule === 'EVIDENCE_FRESHNESS_CHECK' || rule === 'MANUAL') {
    if (mappedEvidence.length === 0) {
      status = rule === 'MANUAL' ? (control.status || 'NOT_TESTED') : 'NON_COMPLIANT';
      details = 'No evidence mapped to this control.';
    } else if (expiredEvidenceCount > 0 && validEvidenceCount === 0) {
      status = 'NON_COMPLIANT';
      details = `All ${expiredEvidenceCount} mapped evidence item(s) are expired or revoked.`;
    } else if (expiredEvidenceCount > 0) {
      status = 'AT_RISK';
      details = `${validEvidenceCount} valid evidence item(s), ${expiredEvidenceCount} expired/revoked.`;
    } else {
      status = 'COMPLIANT';
      details = `${validEvidenceCount} valid evidence item(s) verified within freshness window.`;
    }
  }

  return { status, details };
}

async function listControls(tenantId, filters = {}) {
  let query = `
    SELECT cc.*,
           CONCAT(u.first_name, ' ', u.last_name) AS owner_name,
           u.email AS owner_email,
           (SELECT COUNT(*) FROM control_evidence_mappings cem
            JOIN compliance_evidence ce ON ce.id = cem.evidence_id
            WHERE cem.control_id = cc.id AND cem.tenant_id = cc.tenant_id AND ce.deleted_at IS NULL) AS evidence_count,
           (SELECT COUNT(*) FROM compliance_tasks ct
            WHERE ct.control_id = cc.id AND ct.tenant_id = cc.tenant_id AND ct.deleted_at IS NULL AND ct.status != 'COMPLETED') AS open_tasks_count
    FROM compliance_controls cc
    LEFT JOIN users u ON u.id = cc.owner_id
    WHERE cc.tenant_id = ? AND cc.deleted_at IS NULL
  `;
  const params = [tenantId];

  if (filters.framework) {
    query += ` AND cc.framework = ?`;
    params.push(filters.framework);
  }
  if (filters.status) {
    query += ` AND cc.status = ?`;
    params.push(filters.status);
  }
  if (filters.search) {
    const s = `%${filters.search}%`;
    query += ` AND (cc.control_code LIKE ? OR cc.title LIKE ? OR cc.category LIKE ?)`;
    params.push(s, s, s);
  }

  query += ` ORDER BY cc.framework ASC, cc.control_code ASC`;
  const [rows] = await pool.query(query, params);
  return rows;
}

async function createControl(data, tenantId, actingUserId, reqContext = {}) {
  const controlCode = String(data.control_code || '').trim().toUpperCase();
  const title = String(data.title || '').trim();
  if (!controlCode || !title) {
    throw createHttpError('control_code and title are required', 400);
  }

  const framework = VALID_FRAMEWORKS.includes(data.framework) ? data.framework : 'DPDP';
  const automationRule = VALID_AUTOMATION_RULES.includes(data.automation_rule) ? data.automation_rule : 'MANUAL';
  const status = VALID_CONTROL_STATUSES.includes(data.status) ? data.status : 'NOT_TESTED';
  const reviewFreq = data.review_frequency_days ? Number(data.review_frequency_days) : 90;
  const nextReview = normalizeOptionalDate(data.next_review_date, 'next_review_date') || null;

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();

    if (data.owner_id) {
      await verifyTenantUser(connection, tenantId, data.owner_id, 'Owner');
    }

    const [dup] = await connection.query(
      `SELECT id FROM compliance_controls WHERE tenant_id = ? AND control_code = ? AND deleted_at IS NULL`,
      [tenantId, controlCode]
    );
    if (dup.length > 0) {
      throw createHttpError(`Control code '${controlCode}' already exists for this tenant`, 409);
    }

    const [ins] = await connection.query(
      `INSERT INTO compliance_controls
        (tenant_id, control_code, title, description, framework, category, owner_id, status, automation_rule, review_frequency_days, next_review_date, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        tenantId,
        controlCode,
        title,
        data.description || null,
        framework,
        data.category || 'Privacy Governance',
        data.owner_id ? Number(data.owner_id) : actingUserId,
        status,
        automationRule,
        reviewFreq,
        nextReview,
        actingUserId,
      ]
    );

    await recordComplianceHistory(connection, {
      tenant_id: tenantId,
      entity_type: 'CONTROL',
      entity_id: ins.insertId,
      action: 'CONTROL_CREATED',
      previous_status: null,
      new_status: status,
      performed_by: actingUserId,
      notes: `Control ${controlCode} created under ${framework}`,
    });

    await connection.commit();
    await logSystemEvent(tenantId, actingUserId, null, 'CONTROL_CREATED', 'COMPLIANCE_AUTOMATION', 'compliance_controls', ins.insertId, { controlCode, framework }, reqContext);

    const [rows] = await pool.query(`SELECT * FROM compliance_controls WHERE id = ?`, [ins.insertId]);
    return rows[0];
  } catch (err) {
    await connection.rollback();
    throw err;
  } finally {
    connection.release();
  }
}

async function updateControl(controlId, data, tenantId, actingUserId, reqContext = {}) {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();

    const [existing] = await connection.query(
      `SELECT * FROM compliance_controls WHERE id = ? AND tenant_id = ? AND deleted_at IS NULL FOR UPDATE`,
      [controlId, tenantId]
    );
    if (existing.length === 0) {
      throw createHttpError('Compliance control not found', 404);
    }
    const prev = existing[0];

    if (data.owner_id !== undefined && data.owner_id !== null) {
      await verifyTenantUser(connection, tenantId, data.owner_id, 'Owner');
    }

    const updates = [];
    const params = [];

    if (data.title !== undefined) {
      updates.push('title = ?');
      params.push(String(data.title).trim());
    }
    if (data.description !== undefined) {
      updates.push('description = ?');
      params.push(data.description || null);
    }
    if (data.framework !== undefined) {
      if (!VALID_FRAMEWORKS.includes(data.framework)) throw createHttpError('Invalid framework', 400);
      updates.push('framework = ?');
      params.push(data.framework);
    }
    if (data.category !== undefined) {
      updates.push('category = ?');
      params.push(data.category || null);
    }
    if (data.owner_id !== undefined) {
      updates.push('owner_id = ?');
      params.push(data.owner_id ? Number(data.owner_id) : null);
    }
    if (data.status !== undefined) {
      if (!VALID_CONTROL_STATUSES.includes(data.status)) throw createHttpError('Invalid control status', 400);
      updates.push('status = ?');
      params.push(data.status);
    }
    if (data.automation_rule !== undefined) {
      if (!VALID_AUTOMATION_RULES.includes(data.automation_rule)) throw createHttpError('Invalid automation rule', 400);
      updates.push('automation_rule = ?');
      params.push(data.automation_rule);
    }
    if (data.review_frequency_days !== undefined) {
      updates.push('review_frequency_days = ?');
      params.push(Number(data.review_frequency_days) || 90);
    }
    if (data.next_review_date !== undefined) {
      updates.push('next_review_date = ?');
      params.push(normalizeOptionalDate(data.next_review_date, 'next_review_date'));
    }

    if (updates.length > 0) {
      params.push(controlId, tenantId);
      await connection.query(
        `UPDATE compliance_controls SET ${updates.join(', ')} WHERE id = ? AND tenant_id = ?`,
        params
      );
    }

    await recordComplianceHistory(connection, {
      tenant_id: tenantId,
      entity_type: 'CONTROL',
      entity_id: controlId,
      action: 'CONTROL_UPDATED',
      previous_status: prev.status,
      new_status: data.status || prev.status,
      performed_by: actingUserId,
      notes: 'Control updated',
    });

    await connection.commit();
    await logSystemEvent(tenantId, actingUserId, null, 'CONTROL_UPDATED', 'COMPLIANCE_AUTOMATION', 'compliance_controls', controlId, {}, reqContext);

    const [rows] = await pool.query(`SELECT * FROM compliance_controls WHERE id = ?`, [controlId]);
    return rows[0];
  } catch (err) {
    await connection.rollback();
    throw err;
  } finally {
    connection.release();
  }
}

async function deleteControl(controlId, tenantId, actingUserId) {
  const [res] = await pool.query(
    `UPDATE compliance_controls SET deleted_at = NOW() WHERE id = ? AND tenant_id = ? AND deleted_at IS NULL`,
    [controlId, tenantId]
  );
  if (res.affectedRows === 0) {
    throw createHttpError('Compliance control not found', 404);
  }
  await pool.query(
    `INSERT INTO compliance_evidence_history (tenant_id, entity_type, entity_id, action, performed_by, notes)
     VALUES (?, 'CONTROL', ?, 'CONTROL_DELETED', ?, 'Control archived')`,
    [tenantId, controlId, actingUserId]
  );
  return { deleted: true, id: Number(controlId) };
}

async function evaluateTenantControls(tenantId, actingUserId, controlId = null, reqContext = {}) {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();

    let query = `SELECT * FROM compliance_controls WHERE tenant_id = ? AND deleted_at IS NULL`;
    const params = [tenantId];
    if (controlId) {
      query += ` AND id = ?`;
      params.push(Number(controlId));
    }

    const [controls] = await connection.query(query, params);
    if (controlId && controls.length === 0) {
      throw createHttpError('Compliance control not found', 404);
    }

    const results = [];
    for (const control of controls) {
      const evaluation = await evaluateControlRule(connection, tenantId, control);
      await connection.query(
        `UPDATE compliance_controls
         SET status = ?, last_evaluated_at = NOW(), last_evaluation_details = ?
         WHERE id = ? AND tenant_id = ?`,
        [evaluation.status, evaluation.details, control.id, tenantId]
      );

      if (evaluation.status !== control.status || !control.last_evaluated_at) {
        await recordComplianceHistory(connection, {
          tenant_id: tenantId,
          entity_type: 'CONTROL',
          entity_id: control.id,
          action: 'CONTROL_EVALUATED',
          previous_status: control.status,
          new_status: evaluation.status,
          performed_by: actingUserId,
          notes: evaluation.details,
        });
      }

      results.push({
        id: control.id,
        control_code: control.control_code,
        previous_status: control.status,
        status: evaluation.status,
        details: evaluation.details,
      });
    }

    await connection.commit();
    await logSystemEvent(tenantId, actingUserId, null, 'CONTROLS_EVALUATED', 'COMPLIANCE_AUTOMATION', 'compliance_controls', controlId || null, { evaluated_count: results.length }, reqContext);
    return results;
  } catch (err) {
    await connection.rollback();
    throw err;
  } finally {
    connection.release();
  }
}

const STARTER_DPDP_CONTROLS = [
  {
    control_code: 'DPDP-POL-01',
    title: 'Published Privacy Notice & Governance Policy',
    description: 'Maintain an approved, published organizational privacy/governance policy in effect.',
    framework: 'DPDP',
    category: 'Notice & Policy Governance',
    automation_rule: 'ACTIVE_PRIVACY_POLICY',
  },
  {
    control_code: 'DPDP-CON-02',
    title: 'Explicit Consent Purposes Configured',
    description: 'All personal data processing must map to active itemized consent purposes with lawful basis.',
    framework: 'DPDP',
    category: 'Consent Governance',
    automation_rule: 'CONSENT_PURPOSES_DEFINED',
  },
  {
    control_code: 'DPDP-DSR-03',
    title: 'Data Principal Rights SLA Compliance',
    description: 'Respond to Data Principal access, correction, erasure, and grievance requests within SLA timelines.',
    framework: 'DPDP',
    category: 'Data Principal Rights',
    automation_rule: 'DSR_SLA_HEALTH',
  },
  {
    control_code: 'DPDP-ROPA-04',
    title: 'Record of Processing Activities (RoPA) Maintained',
    description: 'Maintain accurate records of all processing activities, purposes, and retention periods.',
    framework: 'DPDP',
    category: 'Accountability & RoPA',
    automation_rule: 'ROPA_RECORDS_PRESENT',
  },
  {
    control_code: 'DPDP-INV-05',
    title: 'Personal Data Discovery & Asset Inventory',
    description: 'Discover and classify personal data stores, categories, and storage locations.',
    framework: 'DPDP',
    category: 'Personal Data Inventory',
    automation_rule: 'DATA_INVENTORY_MAPPED',
  },
  {
    control_code: 'DPDP-DPIA-06',
    title: 'High-Risk DPIA Mitigation & Sign-Off',
    description: 'Ensure all HIGH and CRITICAL Data Protection Impact Assessments are reviewed and approved.',
    framework: 'DPDP',
    category: 'Impact Assessment',
    automation_rule: 'DPIA_NO_CRITICAL_OPEN',
  },
  {
    control_code: 'DPDP-INC-07',
    title: 'Personal Data Breach Containment & Notification Readiness',
    description: 'Track and resolve HIGH/CRITICAL privacy incidents swiftly to meet CERT-In / DPB obligations.',
    framework: 'DPDP',
    category: 'Breach & Incident Response',
    automation_rule: 'INCIDENT_CONTAINMENT_HEALTH',
  },
  {
    control_code: 'DPDP-TPRM-08',
    title: 'Data Processor / Vendor Assurance Monitoring',
    description: 'Assess third-party processors and collect current compliance assurance evidence.',
    framework: 'DPDP',
    category: 'Third-Party Risk',
    automation_rule: 'VENDOR_RISK_ASSESSED',
  },
];

async function seedStarterDpdpControls(tenantId, actingUserId) {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    let createdCount = 0;

    for (const tpl of STARTER_DPDP_CONTROLS) {
      const [dup] = await connection.query(
        `SELECT id FROM compliance_controls WHERE tenant_id = ? AND control_code = ? AND deleted_at IS NULL`,
        [tenantId, tpl.control_code]
      );
      if (dup.length === 0) {
        const [ins] = await connection.query(
          `INSERT INTO compliance_controls
            (tenant_id, control_code, title, description, framework, category, owner_id, status, automation_rule, review_frequency_days, next_review_date, created_by)
           VALUES (?, ?, ?, ?, ?, ?, ?, 'NOT_TESTED', ?, 90, DATE_ADD(CURDATE(), INTERVAL 90 DAY), ?)`,
          [tenantId, tpl.control_code, tpl.title, tpl.description, tpl.framework, tpl.category, actingUserId, tpl.automation_rule, actingUserId]
        );
        await recordComplianceHistory(connection, {
          tenant_id: tenantId,
          entity_type: 'CONTROL',
          entity_id: ins.insertId,
          action: 'CONTROL_SEEDED',
          previous_status: null,
          new_status: 'NOT_TESTED',
          performed_by: actingUserId,
          notes: `Starter DPDP control ${tpl.control_code} seeded`,
        });
        createdCount += 1;
      }
    }

    await connection.commit();
  } catch (err) {
    await connection.rollback();
    throw err;
  } finally {
    connection.release();
  }

  const evaluations = await evaluateTenantControls(tenantId, actingUserId);
  return { seeded: true, evaluations_count: evaluations.length, evaluations };
}

async function listEvidence(tenantId, filters = {}) {
  let query = `
    SELECT ce.*,
           CONCAT(u.first_name, ' ', u.last_name) AS uploaded_by_name,
           p.title AS policy_title,
           a.title AS audit_title,
           (SELECT COUNT(*) FROM control_evidence_mappings cem WHERE cem.evidence_id = ce.id AND cem.tenant_id = ce.tenant_id) AS mapped_controls_count
    FROM compliance_evidence ce
    LEFT JOIN users u ON u.id = ce.uploaded_by
    LEFT JOIN policies p ON p.id = ce.policy_id
    LEFT JOIN audits a ON a.id = ce.audit_id
    WHERE ce.tenant_id = ? AND ce.deleted_at IS NULL
  `;
  const params = [tenantId];

  if (filters.status) {
    query += ` AND ce.status = ?`;
    params.push(filters.status);
  }
  if (filters.search) {
    const s = `%${filters.search}%`;
    query += ` AND (ce.title LIKE ? OR ce.file_name LIKE ? OR ce.description LIKE ?)`;
    params.push(s, s, s);
  }

  query += ` ORDER BY ce.created_at DESC`;
  const [rows] = await pool.query(query, params);

  return rows.map((row) => ({
    ...row,
    computed_status: computeEvidenceFreshness(row.expires_at, row.status),
  }));
}

async function uploadEvidence({ file, body, tenantId, actingUserId, reqContext = {} }) {
  const title = String(body?.title || (file ? file.originalname : '')).trim();
  if (!title) {
    throw createHttpError('Evidence title is required', 400);
  }

  const sourceType = ['FILE_UPLOAD', 'POLICY_LINK', 'AUDIT_LINK', 'SYSTEM_CHECK'].includes(body?.source_type)
    ? body.source_type
    : file ? 'FILE_UPLOAD' : 'SYSTEM_CHECK';

  if (sourceType === 'FILE_UPLOAD' && !file) {
    throw createHttpError('Evidence file is required for FILE_UPLOAD source type', 400);
  }

  const freshnessDays = body?.freshness_days ? Number(body.freshness_days) : 90;
  let expiresAt = normalizeOptionalDate(body?.expires_at, 'expires_at');
  if (expiresAt === undefined) {
    const dt = new Date(Date.now() + freshnessDays * 86400000);
    expiresAt = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
  }

  let savedFile = null;
  if (file) {
    savedFile = persistUploadedFile({
      file,
      category: 'evidence',
      tenantId,
      rules: EVIDENCE_DOC_RULES,
    });
  }

  const computedStatus = computeEvidenceFreshness(expiresAt, 'VALID');

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();

    if (body?.policy_id) {
      const [pRows] = await connection.query(`SELECT id FROM policies WHERE id = ? AND tenant_id = ? AND deleted_at IS NULL`, [Number(body.policy_id), tenantId]);
      if (pRows.length === 0) throw createHttpError('Linked policy not found in tenant', 404);
    }
    if (body?.audit_id) {
      const [aRows] = await connection.query(`SELECT id FROM audits WHERE id = ? AND tenant_id = ?`, [Number(body.audit_id), tenantId]);
      if (aRows.length === 0) throw createHttpError('Linked audit not found in tenant', 404);
    }

    const [ins] = await connection.query(
      `INSERT INTO compliance_evidence
        (tenant_id, audit_id, policy_id, title, description, source_type, file_name, storage_key, file_size_bytes, mime_type, checksum_sha256, collected_at, expires_at, freshness_days, status, uploaded_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW(), ?, ?, ?, ?)`,
      [
        tenantId,
        body?.audit_id ? Number(body.audit_id) : null,
        body?.policy_id ? Number(body.policy_id) : null,
        title,
        body?.description || null,
        sourceType,
        savedFile ? savedFile.originalFileName : null,
        savedFile ? savedFile.storagePath : null,
        savedFile ? savedFile.fileSizeBytes : null,
        savedFile ? savedFile.mimeType : null,
        savedFile ? savedFile.checksumSha256 : null,
        expiresAt,
        freshnessDays,
        computedStatus,
        actingUserId,
      ]
    );

    if (body?.control_id) {
      const [cRows] = await connection.query(`SELECT id FROM compliance_controls WHERE id = ? AND tenant_id = ? AND deleted_at IS NULL`, [Number(body.control_id), tenantId]);
      if (cRows.length === 0) throw createHttpError('Target compliance control not found in tenant', 404);
      await connection.query(
        `INSERT INTO control_evidence_mappings (tenant_id, control_id, evidence_id, mapped_by, notes)
         VALUES (?, ?, ?, ?, 'Mapped during evidence upload')`,
        [tenantId, Number(body.control_id), ins.insertId, actingUserId]
      );
    }

    await recordComplianceHistory(connection, {
      tenant_id: tenantId,
      entity_type: 'EVIDENCE',
      entity_id: ins.insertId,
      action: 'EVIDENCE_UPLOADED',
      previous_status: null,
      new_status: computedStatus,
      performed_by: actingUserId,
      notes: savedFile ? `Uploaded ${savedFile.originalFileName} (${savedFile.fileSizeBytes} bytes)` : `Recorded evidence '${title}'`,
    });

    await connection.commit();
    await logSystemEvent(tenantId, actingUserId, null, 'EVIDENCE_UPLOADED', 'COMPLIANCE_AUTOMATION', 'compliance_evidence', ins.insertId, { title, sourceType }, reqContext);

    const [rows] = await pool.query(`SELECT * FROM compliance_evidence WHERE id = ?`, [ins.insertId]);
    return rows[0];
  } catch (err) {
    await connection.rollback();
    if (savedFile) removeStoredFile(savedFile.storagePath);
    throw err;
  } finally {
    connection.release();
  }
}

async function updateEvidenceLifecycle(evidenceId, data, tenantId, actingUserId, reqContext = {}) {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();

    const [rows] = await connection.query(
      `SELECT * FROM compliance_evidence WHERE id = ? AND tenant_id = ? AND deleted_at IS NULL FOR UPDATE`,
      [evidenceId, tenantId]
    );
    if (rows.length === 0) {
      throw createHttpError('Compliance evidence not found', 404);
    }
    const ev = rows[0];

    const nextExpires = data.expires_at !== undefined
      ? normalizeOptionalDate(data.expires_at, 'expires_at')
      : ev.expires_at;

    let nextStatus = ev.status;
    let actionLabel = 'EVIDENCE_UPDATED';
    if (data.revoke === true || data.status === 'REVOKED') {
      nextStatus = 'REVOKED';
      actionLabel = 'EVIDENCE_REVOKED';
    } else if (data.renew === true || data.expires_at !== undefined) {
      nextStatus = computeEvidenceFreshness(nextExpires, 'VALID');
      actionLabel = 'EVIDENCE_RENEWED';
    }

    await connection.query(
      `UPDATE compliance_evidence SET expires_at = ?, status = ?, collected_at = CASE WHEN ? = 'EVIDENCE_RENEWED' THEN NOW() ELSE collected_at END WHERE id = ? AND tenant_id = ?`,
      [nextExpires, nextStatus, actionLabel, evidenceId, tenantId]
    );

    await recordComplianceHistory(connection, {
      tenant_id: tenantId,
      entity_type: 'EVIDENCE',
      entity_id: evidenceId,
      action: actionLabel,
      previous_status: ev.status,
      new_status: nextStatus,
      performed_by: actingUserId,
      notes: data.notes || null,
    });

    await connection.commit();
    await logSystemEvent(tenantId, actingUserId, null, actionLabel, 'COMPLIANCE_AUTOMATION', 'compliance_evidence', evidenceId, { nextStatus }, reqContext);

    const [updated] = await pool.query(`SELECT * FROM compliance_evidence WHERE id = ?`, [evidenceId]);
    return updated[0];
  } catch (err) {
    await connection.rollback();
    throw err;
  } finally {
    connection.release();
  }
}

async function getEvidenceForDownload(evidenceId, tenantId, actingUserId, reqContext = {}) {
  const [rows] = await pool.query(
    `SELECT * FROM compliance_evidence WHERE id = ? AND tenant_id = ? AND deleted_at IS NULL`,
    [evidenceId, tenantId]
  );
  if (rows.length === 0) {
    throw createHttpError('Compliance evidence not found', 404);
  }
  const ev = rows[0];
  if (!ev.storage_key) {
    throw createHttpError('This evidence item has no attached binary file', 400);
  }
  const fullPath = resolveSafeStoragePath(ev.storage_key);
  if (!fullPath) {
    throw createHttpError('Evidence file missing or unavailable on storage', 404);
  }
  await logSystemEvent(tenantId, actingUserId, null, 'EVIDENCE_DOWNLOADED', 'COMPLIANCE_AUTOMATION', 'compliance_evidence', evidenceId, { file_name: ev.file_name }, reqContext);
  return { evidence: ev, fullPath };
}

async function deleteEvidence(evidenceId, tenantId, actingUserId) {
  const [res] = await pool.query(
    `UPDATE compliance_evidence SET deleted_at = NOW() WHERE id = ? AND tenant_id = ? AND deleted_at IS NULL`,
    [evidenceId, tenantId]
  );
  if (res.affectedRows === 0) {
    throw createHttpError('Compliance evidence not found', 404);
  }
  await pool.query(
    `INSERT INTO compliance_evidence_history (tenant_id, entity_type, entity_id, action, performed_by, notes)
     VALUES (?, 'EVIDENCE', ?, 'EVIDENCE_DELETED', ?, 'Evidence archived')`,
    [tenantId, evidenceId, actingUserId]
  );
  return { deleted: true, id: Number(evidenceId) };
}

async function mapEvidenceToControl(controlId, evidenceId, notes, tenantId, actingUserId) {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();

    const [cRows] = await connection.query(`SELECT id, control_code FROM compliance_controls WHERE id = ? AND tenant_id = ? AND deleted_at IS NULL`, [controlId, tenantId]);
    if (cRows.length === 0) throw createHttpError('Compliance control not found', 404);

    const [eRows] = await connection.query(`SELECT id, title FROM compliance_evidence WHERE id = ? AND tenant_id = ? AND deleted_at IS NULL`, [evidenceId, tenantId]);
    if (eRows.length === 0) throw createHttpError('Compliance evidence not found', 404);

    await connection.query(
      `INSERT INTO control_evidence_mappings (tenant_id, control_id, evidence_id, mapped_by, notes)
       VALUES (?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE notes = VALUES(notes), mapped_by = VALUES(mapped_by)`,
      [tenantId, controlId, evidenceId, actingUserId, notes || null]
    );

    await recordComplianceHistory(connection, {
      tenant_id: tenantId,
      entity_type: 'CONTROL',
      entity_id: controlId,
      action: 'EVIDENCE_MAPPED',
      performed_by: actingUserId,
      notes: `Mapped evidence #${evidenceId} (${eRows[0].title}) to ${cRows[0].control_code}`,
    });

    await connection.commit();
    return { control_id: Number(controlId), evidence_id: Number(evidenceId), mapped: true };
  } catch (err) {
    await connection.rollback();
    throw err;
  } finally {
    connection.release();
  }
}

async function unmapEvidenceFromControl(controlId, evidenceId, tenantId, actingUserId) {
  const [res] = await pool.query(
    `DELETE FROM control_evidence_mappings WHERE tenant_id = ? AND control_id = ? AND evidence_id = ?`,
    [tenantId, controlId, evidenceId]
  );
  if (res.affectedRows === 0) {
    throw createHttpError('Control-evidence mapping not found', 404);
  }
  await pool.query(
    `INSERT INTO compliance_evidence_history (tenant_id, entity_type, entity_id, action, performed_by, notes)
     VALUES (?, 'CONTROL', ?, 'EVIDENCE_UNMAPPED', ?, ?)`,
    [tenantId, controlId, actingUserId, `Unmapped evidence #${evidenceId}`]
  );
  return { unmapped: true };
}

async function getControlMappings(controlId, tenantId) {
  const [cRows] = await pool.query(`SELECT id FROM compliance_controls WHERE id = ? AND tenant_id = ? AND deleted_at IS NULL`, [controlId, tenantId]);
  if (cRows.length === 0) throw createHttpError('Compliance control not found', 404);

  const [rows] = await pool.query(
    `SELECT cem.id AS mapping_id, cem.notes AS mapping_notes, cem.created_at AS mapped_at,
            ce.*, CONCAT(u.first_name, ' ', u.last_name) AS uploaded_by_name
     FROM control_evidence_mappings cem
     JOIN compliance_evidence ce ON ce.id = cem.evidence_id
     LEFT JOIN users u ON u.id = ce.uploaded_by
     WHERE cem.tenant_id = ? AND cem.control_id = ? AND ce.deleted_at IS NULL
     ORDER BY cem.created_at DESC`,
    [tenantId, controlId]
  );
  return rows.map((r) => ({
    ...r,
    computed_status: computeEvidenceFreshness(r.expires_at, r.status),
  }));
}

async function listTasks(tenantId, filters = {}) {
  let query = `
    SELECT ct.*,
           CONCAT(u1.first_name, ' ', u1.last_name) AS assignee_name,
           CONCAT(u2.first_name, ' ', u2.last_name) AS assigned_by_name,
           cc.control_code,
           cc.title AS control_title
    FROM compliance_tasks ct
    LEFT JOIN users u1 ON u1.id = ct.assigned_to
    LEFT JOIN users u2 ON u2.id = ct.assigned_by
    LEFT JOIN compliance_controls cc ON cc.id = ct.control_id
    WHERE ct.tenant_id = ? AND ct.deleted_at IS NULL
  `;
  const params = [tenantId];

  if (filters.status) {
    query += ` AND ct.status = ?`;
    params.push(filters.status);
  }
  if (filters.control_id) {
    query += ` AND ct.control_id = ?`;
    params.push(Number(filters.control_id));
  }
  if (filters.assigned_to) {
    query += ` AND ct.assigned_to = ?`;
    params.push(Number(filters.assigned_to));
  }

  query += ` ORDER BY CASE WHEN ct.status = 'COMPLETED' THEN 1 ELSE 0 END ASC, ct.due_date ASC, ct.created_at DESC`;
  const [rows] = await pool.query(query, params);
  return rows;
}

async function createTask(data, tenantId, actingUserId) {
  const title = String(data.title || '').trim();
  if (!title) throw createHttpError('Task title is required', 400);

  const priority = VALID_TASK_PRIORITIES.includes(data.priority) ? data.priority : 'MEDIUM';
  const dueDate = normalizeOptionalDate(data.due_date, 'due_date') || null;

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();

    if (data.control_id) {
      const [cRows] = await connection.query(`SELECT id FROM compliance_controls WHERE id = ? AND tenant_id = ? AND deleted_at IS NULL`, [Number(data.control_id), tenantId]);
      if (cRows.length === 0) throw createHttpError('Linked control not found in tenant', 404);
    }
    if (data.assigned_to) {
      await verifyTenantUser(connection, tenantId, data.assigned_to, 'Assignee');
    }

    const [ins] = await connection.query(
      `INSERT INTO compliance_tasks
        (tenant_id, control_id, title, description, assigned_to, assigned_by, priority, status, due_date)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'OPEN', ?)`,
      [
        tenantId,
        data.control_id ? Number(data.control_id) : null,
        title,
        data.description || null,
        data.assigned_to ? Number(data.assigned_to) : null,
        actingUserId,
        priority,
        dueDate,
      ]
    );

    if (data.assigned_to) {
      await createNotification({
        tenant_id: tenantId,
        user_id: Number(data.assigned_to),
        title: 'New compliance task assigned',
        message: `Task '${title}' (${priority}) has been assigned to you.`,
        module: 'COMPLIANCE',
        entity_type: 'compliance_tasks',
        entity_id: ins.insertId,
      }, connection);
    }

    await recordComplianceHistory(connection, {
      tenant_id: tenantId,
      entity_type: 'TASK',
      entity_id: ins.insertId,
      action: 'TASK_CREATED',
      new_status: 'OPEN',
      performed_by: actingUserId,
      notes: `Task '${title}' created`,
    });

    await connection.commit();
    const [rows] = await pool.query(`SELECT * FROM compliance_tasks WHERE id = ?`, [ins.insertId]);
    return rows[0];
  } catch (err) {
    await connection.rollback();
    throw err;
  } finally {
    connection.release();
  }
}

async function updateTask(taskId, data, tenantId, actingUserId) {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();

    const [rows] = await connection.query(
      `SELECT * FROM compliance_tasks WHERE id = ? AND tenant_id = ? AND deleted_at IS NULL FOR UPDATE`,
      [taskId, tenantId]
    );
    if (rows.length === 0) throw createHttpError('Compliance task not found', 404);
    const prev = rows[0];

    if (data.assigned_to !== undefined && data.assigned_to !== null) {
      await verifyTenantUser(connection, tenantId, data.assigned_to, 'Assignee');
    }

    const updates = [];
    const params = [];

    if (data.title !== undefined) {
      updates.push('title = ?');
      params.push(String(data.title).trim());
    }
    if (data.description !== undefined) {
      updates.push('description = ?');
      params.push(data.description || null);
    }
    if (data.assigned_to !== undefined) {
      updates.push('assigned_to = ?');
      params.push(data.assigned_to ? Number(data.assigned_to) : null);
    }
    if (data.priority !== undefined) {
      if (!VALID_TASK_PRIORITIES.includes(data.priority)) throw createHttpError('Invalid task priority', 400);
      updates.push('priority = ?');
      params.push(data.priority);
    }
    if (data.status !== undefined) {
      if (!VALID_TASK_STATUSES.includes(data.status)) throw createHttpError('Invalid task status', 400);
      updates.push('status = ?');
      params.push(data.status);
      if (data.status === 'COMPLETED') {
        updates.push('completed_at = NOW()');
      } else {
        updates.push('completed_at = NULL');
      }
    }
    if (data.due_date !== undefined) {
      updates.push('due_date = ?');
      params.push(normalizeOptionalDate(data.due_date, 'due_date'));
    }
    if (data.resolution_notes !== undefined) {
      updates.push('resolution_notes = ?');
      params.push(data.resolution_notes || null);
    }

    if (updates.length > 0) {
      params.push(taskId, tenantId);
      await connection.query(
        `UPDATE compliance_tasks SET ${updates.join(', ')} WHERE id = ? AND tenant_id = ?`,
        params
      );
    }

    await recordComplianceHistory(connection, {
      tenant_id: tenantId,
      entity_type: 'TASK',
      entity_id: taskId,
      action: data.status === 'COMPLETED' ? 'TASK_COMPLETED' : 'TASK_UPDATED',
      previous_status: prev.status,
      new_status: data.status || prev.status,
      performed_by: actingUserId,
      notes: data.resolution_notes || null,
    });

    await connection.commit();
    const [updated] = await pool.query(`SELECT * FROM compliance_tasks WHERE id = ?`, [taskId]);
    return updated[0];
  } catch (err) {
    await connection.rollback();
    throw err;
  } finally {
    connection.release();
  }
}

async function deleteTask(taskId, tenantId, actingUserId) {
  const [res] = await pool.query(
    `UPDATE compliance_tasks SET deleted_at = NOW() WHERE id = ? AND tenant_id = ? AND deleted_at IS NULL`,
    [taskId, tenantId]
  );
  if (res.affectedRows === 0) throw createHttpError('Compliance task not found', 404);
  await pool.query(
    `INSERT INTO compliance_evidence_history (tenant_id, entity_type, entity_id, action, performed_by, notes)
     VALUES (?, 'TASK', ?, 'TASK_DELETED', ?, 'Task removed')`,
    [tenantId, taskId, actingUserId]
  );
  return { deleted: true, id: Number(taskId) };
}

async function getComplianceOverview(tenantId) {
  const [controlRows] = await pool.query(
    `SELECT
       COUNT(*) AS total,
       SUM(CASE WHEN status = 'COMPLIANT' THEN 1 ELSE 0 END) AS compliant,
       SUM(CASE WHEN status = 'AT_RISK' THEN 1 ELSE 0 END) AS at_risk,
       SUM(CASE WHEN status = 'NON_COMPLIANT' THEN 1 ELSE 0 END) AS non_compliant,
       SUM(CASE WHEN status = 'NOT_TESTED' THEN 1 ELSE 0 END) AS not_tested
     FROM compliance_controls
     WHERE tenant_id = ? AND deleted_at IS NULL`,
    [tenantId]
  );
  const c = controlRows[0] || {};
  const totalControls = Number(c.total || 0);
  const compliantControls = Number(c.compliant || 0);
  const controlReadinessPct = totalControls > 0 ? Math.round((compliantControls / totalControls) * 100) : 0;

  const [evRows] = await pool.query(
    `SELECT id, expires_at, status FROM compliance_evidence WHERE tenant_id = ? AND deleted_at IS NULL`,
    [tenantId]
  );
  const evidenceCounts = { total: evRows.length, valid: 0, expiring_soon: 0, expired: 0, revoked: 0 };
  for (const r of evRows) {
    const eff = computeEvidenceFreshness(r.expires_at, r.status);
    if (eff === 'VALID') evidenceCounts.valid += 1;
    else if (eff === 'EXPIRING_SOON') evidenceCounts.expiring_soon += 1;
    else if (eff === 'EXPIRED') evidenceCounts.expired += 1;
    else if (eff === 'REVOKED') evidenceCounts.revoked += 1;
  }

  const [taskRows] = await pool.query(
    `SELECT
       COUNT(*) AS total,
       SUM(CASE WHEN status = 'OPEN' THEN 1 ELSE 0 END) AS open_tasks,
       SUM(CASE WHEN status = 'IN_PROGRESS' THEN 1 ELSE 0 END) AS in_progress_tasks,
       SUM(CASE WHEN status = 'COMPLETED' THEN 1 ELSE 0 END) AS completed_tasks,
       SUM(CASE WHEN status != 'COMPLETED' AND due_date IS NOT NULL AND due_date < CURDATE() THEN 1 ELSE 0 END) AS overdue_tasks
     FROM compliance_tasks
     WHERE tenant_id = ? AND deleted_at IS NULL`,
    [tenantId]
  );
  const t = taskRows[0] || {};

  // Live DPDP Compliance Pillar Aggregation
  const [[policyStats]] = await pool.query(
    `SELECT COUNT(*) AS total, SUM(CASE WHEN status = 'PUBLISHED' THEN 1 ELSE 0 END) AS published
     FROM policies WHERE tenant_id = ? AND deleted_at IS NULL`,
    [tenantId]
  );
  const [[purposeStats]] = await pool.query(
    `SELECT COUNT(*) AS total, SUM(CASE WHEN status = 'ACTIVE' THEN 1 ELSE 0 END) AS active_count
     FROM consent_purposes WHERE tenant_id = ? AND deleted_at IS NULL`,
    [tenantId]
  );
  const [[consentStats]] = await pool.query(
    `SELECT COUNT(*) AS total,
            SUM(CASE WHEN status = 'GRANTED' THEN 1 ELSE 0 END) AS granted,
            SUM(CASE WHEN status = 'WITHDRAWN' THEN 1 ELSE 0 END) AS withdrawn
     FROM consent_records WHERE tenant_id = ? AND deleted_at IS NULL`,
    [tenantId]
  );
  const [[dsrStats]] = await pool.query(
    `SELECT COUNT(*) AS total,
            SUM(CASE WHEN status IN ('CLOSED','COMPLETED') THEN 1 ELSE 0 END) AS completed,
            SUM(CASE WHEN status NOT IN ('CLOSED','COMPLETED','REJECTED') AND due_at IS NOT NULL AND due_at < NOW() THEN 1 ELSE 0 END) AS overdue
     FROM data_subject_requests WHERE tenant_id = ? AND deleted_at IS NULL`,
    [tenantId]
  );
  const [[ropaStats]] = await pool.query(
    `SELECT COUNT(*) AS total FROM ropa_records WHERE tenant_id = ? AND deleted_at IS NULL`,
    [tenantId]
  );
  const [[assetStats]] = await pool.query(
    `SELECT COUNT(*) AS total FROM data_assets WHERE tenant_id = ? AND deleted_at IS NULL`,
    [tenantId]
  );
  const [[dpiaStats]] = await pool.query(
    `SELECT COUNT(*) AS total,
            SUM(CASE WHEN risk_level IN ('HIGH','CRITICAL') AND status != 'APPROVED' THEN 1 ELSE 0 END) AS open_high
     FROM dpia_assessments WHERE tenant_id = ? AND deleted_at IS NULL`,
    [tenantId]
  );
  const [[incStats]] = await pool.query(
    `SELECT COUNT(*) AS total,
            SUM(CASE WHEN severity IN ('HIGH','CRITICAL') AND status != 'CLOSED' THEN 1 ELSE 0 END) AS open_critical
     FROM privacy_incidents WHERE tenant_id = ? AND deleted_at IS NULL`,
    [tenantId]
  );

  const dpdpPillars = [
    {
      key: 'notice_policy',
      label: 'Notice & Policy Governance',
      status: Number(policyStats?.published || 0) > 0 ? 'COMPLIANT' : 'NON_COMPLIANT',
      metric: `${Number(policyStats?.published || 0)}/${Number(policyStats?.total || 0)} Published Policies`,
    },
    {
      key: 'consent_governance',
      label: 'Consent & Purpose Limitation',
      status: Number(purposeStats?.active_count || 0) > 0 ? 'COMPLIANT' : 'NON_COMPLIANT',
      metric: `${Number(purposeStats?.active_count || 0)} Active Purposes • ${Number(consentStats?.granted || 0)} Granted Consents`,
    },
    {
      key: 'dprm',
      label: 'Data Principal Rights (DPRM)',
      status: Number(dsrStats?.overdue || 0) === 0 ? 'COMPLIANT' : 'AT_RISK',
      metric: `${Number(dsrStats?.completed || 0)}/${Number(dsrStats?.total || 0)} Completed • ${Number(dsrStats?.overdue || 0)} Overdue`,
    },
    {
      key: 'inventory_ropa',
      label: 'Data Discovery & RoPA',
      status: Number(ropaStats?.total || 0) > 0 && Number(assetStats?.total || 0) > 0 ? 'COMPLIANT' : 'AT_RISK',
      metric: `${Number(assetStats?.total || 0)} Data Assets • ${Number(ropaStats?.total || 0)} RoPA Activities`,
    },
    {
      key: 'dpia',
      label: 'DPIA & Risk Controls',
      status: Number(dpiaStats?.open_high || 0) === 0 ? 'COMPLIANT' : 'AT_RISK',
      metric: `${Number(dpiaStats?.total || 0)} DPIAs • ${Number(dpiaStats?.open_high || 0)} High/Critical Pending`,
    },
    {
      key: 'incidents',
      label: 'Breach & Incident Response',
      status: Number(incStats?.open_critical || 0) === 0 ? 'COMPLIANT' : 'NON_COMPLIANT',
      metric: `${Number(incStats?.open_critical || 0)} Open High/Critical Incidents`,
    },
    {
      key: 'evidence_assurance',
      label: 'Audit Evidence Freshness',
      status: evidenceCounts.expired > 0 ? 'AT_RISK' : evidenceCounts.valid > 0 ? 'COMPLIANT' : 'NOT_TESTED',
      metric: `${evidenceCounts.valid} Valid • ${evidenceCounts.expiring_soon} Expiring • ${evidenceCounts.expired} Expired`,
    },
  ];

  const dpdpCompliantCount = dpdpPillars.filter((p) => p.status === 'COMPLIANT').length;
  const dpdpReadinessPct = Math.round((dpdpCompliantCount / dpdpPillars.length) * 100);

  return {
    controls: {
      total: totalControls,
      compliant: compliantControls,
      at_risk: Number(c.at_risk || 0),
      non_compliant: Number(c.non_compliant || 0),
      not_tested: Number(c.not_tested || 0),
      readiness_score: controlReadinessPct,
    },
    evidence: evidenceCounts,
    tasks: {
      total: Number(t.total || 0),
      open: Number(t.open_tasks || 0),
      in_progress: Number(t.in_progress_tasks || 0),
      completed: Number(t.completed_tasks || 0),
      overdue: Number(t.overdue_tasks || 0),
    },
    dpdp: {
      readiness_score: dpdpReadinessPct,
      compliant_pillars: dpdpCompliantCount,
      total_pillars: dpdpPillars.length,
      pillars: dpdpPillars,
      consent_totals: {
        total: Number(consentStats?.total || 0),
        granted: Number(consentStats?.granted || 0),
        withdrawn: Number(consentStats?.withdrawn || 0),
      },
    },
  };
}

async function getComplianceHistory(tenantId, filters = {}) {
  let query = `
    SELECT ceh.*, CONCAT(u.first_name, ' ', u.last_name) AS performed_by_name, u.email AS performed_by_email
    FROM compliance_evidence_history ceh
    LEFT JOIN users u ON u.id = ceh.performed_by
    WHERE ceh.tenant_id = ?
  `;
  const params = [tenantId];

  if (filters.entity_type) {
    query += ` AND ceh.entity_type = ?`;
    params.push(filters.entity_type);
  }
  if (filters.entity_id) {
    query += ` AND ceh.entity_id = ?`;
    params.push(Number(filters.entity_id));
  }

  query += ` ORDER BY ceh.performed_at DESC LIMIT 100`;
  const [rows] = await pool.query(query, params);
  return rows;
}

function escapeCsvCell(val) {
  if (val === null || val === undefined) return '';
  const str = String(val);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

async function generateComplianceReport(tenantId, format = 'json') {
  const overview = await getComplianceOverview(tenantId);
  const controls = await listControls(tenantId);
  const evidence = await listEvidence(tenantId);
  const tasks = await listTasks(tenantId);

  const reportPayload = {
    generated_at: new Date().toISOString(),
    tenant_id: tenantId,
    overview,
    controls,
    evidence,
    tasks,
  };

  if (String(format).toLowerCase() === 'csv') {
    const headers = ['Section', 'Code/ID', 'Title', 'Framework/Source', 'Status', 'Owner/Uploader', 'Details/Metric'];
    const lines = [headers.map(escapeCsvCell).join(',')];

    for (const p of overview.dpdp.pillars) {
      lines.push(['DPDP_PILLAR', p.key, p.label, 'DPDP', p.status, 'System', p.metric].map(escapeCsvCell).join(','));
    }
    for (const ctrl of controls) {
      lines.push([
        'CONTROL',
        ctrl.control_code,
        ctrl.title,
        ctrl.framework,
        ctrl.status,
        ctrl.owner_name || '',
        ctrl.last_evaluation_details || '',
      ].map(escapeCsvCell).join(','));
    }
    for (const ev of evidence) {
      lines.push([
        'EVIDENCE',
        `EV-${ev.id}`,
        ev.title,
        ev.source_type,
        ev.computed_status || ev.status,
        ev.uploaded_by_name || '',
        ev.expires_at ? `Expires ${ev.expires_at}` : 'No expiry',
      ].map(escapeCsvCell).join(','));
    }
    for (const task of tasks) {
      lines.push([
        'TASK',
        `TSK-${task.id}`,
        task.title,
        task.priority,
        task.status,
        task.assignee_name || '',
        task.due_date ? `Due ${task.due_date}` : '',
      ].map(escapeCsvCell).join(','));
    }

    return {
      contentType: 'text/csv; charset=utf-8',
      filename: `trustsphere-compliance-report-tenant-${tenantId}.csv`,
      body: lines.join('\r\n'),
    };
  }

  return {
    contentType: 'application/json',
    filename: `trustsphere-compliance-report-tenant-${tenantId}.json`,
    body: reportPayload,
  };
}

module.exports = {
  computeEvidenceFreshness,
  listControls,
  createControl,
  updateControl,
  deleteControl,
  evaluateTenantControls,
  seedStarterDpdpControls,
  listEvidence,
  uploadEvidence,
  updateEvidenceLifecycle,
  getEvidenceForDownload,
  deleteEvidence,
  mapEvidenceToControl,
  unmapEvidenceFromControl,
  getControlMappings,
  listTasks,
  createTask,
  updateTask,
  deleteTask,
  getComplianceOverview,
  getComplianceHistory,
  generateComplianceReport,
};
