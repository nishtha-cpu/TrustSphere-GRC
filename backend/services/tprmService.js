const pool = require('../config/database');
const { logSystemEvent } = require('./systemAuditService');
const {
  TPRM_EVIDENCE_RULES,
  persistUploadedFile,
  resolveSafeStoragePath,
  removeStoredFile,
} = require('../utils/fileStorage');

const VALID_VENDOR_STATUSES = ['Yes', 'No', 'Partial', 'Not Applicable'];
const VALID_RISK_RATINGS = ['High', 'Medium', 'Low', 'No Risk'];
const VALID_DATA_SENSITIVITIES = ['HIGH_RISK', 'MEDIUM_RISK', 'LOW_RISK', 'NO_RISK'];
const INTERNAL_VIEW_ROLES = [
  'SYSTEM_ADMIN',
  'TENANT_ADMIN',
  'RISK_MANAGER',
  'RISK_MGR',
  'SEC_OFFICER',
  'AUDITOR',
  'POLICY_MGR',
];
const EVALUATOR_WRITE_ROLES = [
  'SYSTEM_ADMIN',
  'TENANT_ADMIN',
  'RISK_MANAGER',
  'RISK_MGR',
  'SEC_OFFICER',
];

function createHttpError(message, status = 400) {
  const err = new Error(message);
  err.status = status;
  return err;
}

function hasRoleInList(userRoles = [], allowedRoles = []) {
  return (userRoles || []).some((code) => allowedRoles.includes(code));
}

function isInternalViewer(user) {
  return hasRoleInList(user?.roles || [], INTERNAL_VIEW_ROLES);
}

function isEvaluatorWriter(user) {
  return hasRoleInList(user?.roles || [], EVALUATOR_WRITE_ROLES);
}

function isAuditorOnly(user) {
  const roles = user?.roles || [];
  return roles.length > 0 && !isEvaluatorWriter(user) && roles.includes('AUDITOR');
}

function safeJsonParse(raw, fallback = null) {
  if (!raw) return fallback;
  if (typeof raw === 'object') return raw;
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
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

function mapOutcomeToVendorRiskEnum(outcome) {
  if (outcome === 'High') return 'HIGH';
  if (outcome === 'Medium') return 'MEDIUM';
  if (outcome === 'Low' || outcome === 'No Risk') return 'LOW';
  return null;
}

async function recordAssessmentHistory(
  connection,
  { tenant_id, assessment_id, question_id = null, action, from_status = null, to_status = null, performed_by = null, details = null }
) {
  await connection.query(
    `INSERT INTO tprm_assessment_history
      (tenant_id, assessment_id, question_id, action, from_status, to_status, performed_by, details)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [tenant_id, assessment_id, question_id, action, from_status, to_status, performed_by, details]
  );
}

async function verifyTenantUser(connection, tenantId, userId, label = 'User') {
  if (!userId) return null;
  const [rows] = await connection.query(
    `SELECT id, tenant_id, email, first_name, last_name, status
     FROM users
     WHERE id = ? AND tenant_id = ? AND deleted_at IS NULL`,
    [Number(userId), tenantId]
  );
  if (rows.length === 0) {
    throw createHttpError(`${label} does not belong to this tenant`, 400);
  }
  return rows[0];
}

// ==========================================
// LEGACY BRD WEIGHTED SCORING (PRESERVED)
// ==========================================
function calculateTPRMScore(sensitivity, compliance, security, maturity, incidentHistory) {
  const score = Math.round(
    Number(sensitivity) * 0.25 +
      Number(compliance) * 0.2 +
      Number(security) * 0.25 +
      Number(maturity) * 0.15 +
      Number(incidentHistory) * 0.15
  );
  let level = 'LOW';
  if (score >= 75) level = 'CRITICAL';
  else if (score >= 50) level = 'HIGH';
  else if (score >= 25) level = 'MEDIUM';
  return { score, level };
}

async function listVendors(tenantId, filters = {}) {
  let query = `
    SELECT v.*, u.email AS owner_email
    FROM vendors v
    LEFT JOIN users u ON v.owner_id = u.id
    WHERE v.tenant_id = ? AND v.deleted_at IS NULL
  `;
  const params = [tenantId];

  if (filters.status) {
    query += ` AND v.status = ?`;
    params.push(filters.status);
  }
  if (filters.risk_classification) {
    query += ` AND v.risk_classification = ?`;
    params.push(filters.risk_classification);
  }
  if (filters.search) {
    query += ` AND (v.vendor_name LIKE ? OR v.vendor_code LIKE ? OR v.vendor_type LIKE ?)`;
    const pattern = `%${filters.search.trim()}%`;
    params.push(pattern, pattern, pattern);
  }

  query += ` ORDER BY v.id DESC`;
  const [rows] = await pool.query(query, params);
  return rows;
}

async function getVendorById(tenantId, vendorId) {
  const [rows] = await pool.query(
    `SELECT v.*, u.email AS owner_email
     FROM vendors v
     LEFT JOIN users u ON v.owner_id = u.id
     WHERE v.id = ? AND v.tenant_id = ? AND v.deleted_at IS NULL`,
    [vendorId, tenantId]
  );
  if (rows.length === 0) return null;

  const vendor = rows[0];
  const [assessments] = await pool.query(
    `SELECT a.*, u.email AS reviewer_email
     FROM tprm_assessments a
     LEFT JOIN users u ON a.reviewed_by = u.id
     WHERE a.vendor_id = ? AND a.tenant_id = ?
     ORDER BY a.id DESC`,
    [vendorId, tenantId]
  );
  const [findings] = await pool.query(
    `SELECT f.*, u.email AS owner_email
     FROM tprm_findings f
     LEFT JOIN users u ON f.owner_id = u.id
     WHERE f.vendor_id = ? AND f.tenant_id = ?
     ORDER BY f.id DESC`,
    [vendorId, tenantId]
  );

  vendor.assessments = assessments;
  vendor.findings = findings;
  return vendor;
}

async function createVendor(actingUserId, tenantId, data, reqContext = {}) {
  const { vendor_name, vendor_type, owner_id, services_provided, data_handled, contact_email } = data;

  if (!vendor_name || !vendor_name.trim() || !vendor_type || !services_provided || !contact_email) {
    throw createHttpError('vendor_name, vendor_type, services_provided, and contact_email are required', 400);
  }

  const vendorCode = `VEND-${Date.now()}`;
  const [res] = await pool.query(
    `INSERT INTO vendors
     (tenant_id, vendor_code, vendor_name, vendor_type, status, owner_id, services_provided, data_handled, risk_classification, contact_email)
     VALUES (?, ?, ?, ?, 'ACTIVE', ?, ?, ?, 'MEDIUM', ?)`,
    [
      tenantId,
      vendorCode,
      vendor_name.trim(),
      vendor_type.trim(),
      owner_id || actingUserId || null,
      services_provided.trim(),
      data_handled || 'Operational Data',
      contact_email.trim(),
    ]
  );

  const vendorId = res.insertId;
  await logSystemEvent(
    tenantId,
    actingUserId,
    null,
    'CREATE_VENDOR',
    'TPRM',
    'VENDOR',
    vendorId,
    { vendor_name, vendorCode },
    reqContext
  );
  return getVendorById(tenantId, vendorId);
}

async function createTPRMAssessment(actingUserId, tenantId, vendorId, data, reqContext = {}) {
  const vendor = await getVendorById(tenantId, vendorId);
  if (!vendor) {
    throw createHttpError('Vendor not found', 404);
  }

  const {
    sensitivity_score = 50,
    compliance_exposure_score = 50,
    security_controls_score = 50,
    vendor_maturity_score = 50,
    incident_history_score = 50,
    questionnaire_answers,
  } = data;

  const { score, level } = calculateTPRMScore(
    sensitivity_score,
    compliance_exposure_score,
    security_controls_score,
    vendor_maturity_score,
    incident_history_score
  );

  const assessmentNumber = `TPRM-${Date.now()}`;

  const [res] = await pool.query(
    `INSERT INTO tprm_assessments
     (tenant_id, assessment_number, vendor_id, assessment_mode, sensitivity_score, compliance_exposure_score, security_controls_score, vendor_maturity_score, incident_history_score, overall_risk_score, risk_level, questionnaire_answers, status, created_by)
     VALUES (?, ?, ?, 'LEGACY_SCORE', ?, ?, ?, ?, ?, ?, ?, ?, 'SUBMITTED', ?)`,
    [
      tenantId,
      assessmentNumber,
      vendorId,
      sensitivity_score,
      compliance_exposure_score,
      security_controls_score,
      vendor_maturity_score,
      incident_history_score,
      score,
      level,
      questionnaire_answers ? JSON.stringify(questionnaire_answers) : null,
      actingUserId || null,
    ]
  );

  await pool.query(
    `UPDATE vendors SET risk_classification = ? WHERE id = ? AND tenant_id = ?`,
    [level, vendorId, tenantId]
  );

  await logSystemEvent(
    tenantId,
    actingUserId,
    null,
    'CREATE_TPRM_ASSESSMENT',
    'TPRM',
    'TPRM_ASSESSMENT',
    res.insertId,
    { assessmentNumber, score, level },
    reqContext
  );

  return {
    id: res.insertId,
    assessment_number: assessmentNumber,
    vendor_id: Number(vendorId),
    assessment_mode: 'LEGACY_SCORE',
    overall_risk_score: score,
    risk_level: level,
    status: 'SUBMITTED',
  };
}

async function addTPRMFinding(actingUserId, tenantId, vendorId, data) {
  const vendor = await getVendorById(tenantId, vendorId);
  if (!vendor) {
    throw createHttpError('Vendor not found', 404);
  }

  const { assessment_id, finding_title, category, severity = 'MEDIUM', remediation_plan, owner_id } = data;
  if (!finding_title || !category || !remediation_plan) {
    throw createHttpError('finding_title, category, and remediation_plan are required', 400);
  }

  if (assessment_id) {
    const [assessRows] = await pool.query(
      `SELECT id FROM tprm_assessments WHERE id = ? AND vendor_id = ? AND tenant_id = ?`,
      [assessment_id, vendorId, tenantId]
    );
    if (assessRows.length === 0) {
      throw createHttpError('TPRM assessment not found for vendor', 404);
    }
  }

  const [res] = await pool.query(
    `INSERT INTO tprm_findings
     (tenant_id, assessment_id, vendor_id, finding_title, category, severity, remediation_plan, owner_id, status)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'OPEN')`,
    [
      tenantId,
      assessment_id || 0,
      vendorId,
      finding_title.trim(),
      category.trim(),
      severity,
      remediation_plan.trim(),
      owner_id || actingUserId || null,
    ]
  );

  return { id: res.insertId, vendor_id: Number(vendorId), finding_title, severity, status: 'OPEN' };
}

// ==========================================
// PARTICIPANTS PICKER (TENANT-SCOPED)
// ==========================================
async function listParticipants(tenantId) {
  const [rows] = await pool.query(
    `SELECT u.id, u.email, u.first_name, u.last_name, u.status,
            GROUP_CONCAT(DISTINCT r.code ORDER BY r.code SEPARATOR ',') AS role_codes
     FROM users u
     LEFT JOIN user_roles ur ON ur.user_id = u.id
     LEFT JOIN roles r ON r.id = ur.role_id AND (r.tenant_id = ? OR r.tenant_id IS NULL)
     WHERE u.tenant_id = ? AND u.deleted_at IS NULL AND u.status = 'ACTIVE'
     GROUP BY u.id, u.email, u.first_name, u.last_name, u.status
     ORDER BY u.first_name ASC, u.last_name ASC, u.id ASC`,
    [tenantId, tenantId]
  );
  return rows.map((u) => ({
    id: u.id,
    email: u.email,
    first_name: u.first_name,
    last_name: u.last_name,
    name: `${u.first_name || ''} ${u.last_name || ''}`.trim() || u.email,
    roles: u.role_codes ? u.role_codes.split(',') : [],
  }));
}

// ==========================================
// QUESTION BANK & VERSION MANAGEMENT
// ==========================================
async function listQuestionBankVersions(tenantId) {
  const [rows] = await pool.query(
    `SELECT v.*,
            (SELECT COUNT(*) FROM tprm_questionnaire_sections s WHERE s.version_id = v.id) AS section_count,
            (SELECT COUNT(*) FROM tprm_questionnaire_questions q WHERE q.version_id = v.id) AS question_count
     FROM tprm_questionnaire_versions v
     WHERE v.tenant_id IS NULL OR v.tenant_id = ?
     ORDER BY v.is_official DESC, v.id ASC`,
    [tenantId]
  );

  return rows.map((row) => ({
    ...row,
    document_control: safeJsonParse(row.document_control_json, {}),
    instructions: safeJsonParse(row.instructions_json, []),
  }));
}

async function getQuestionBankVersionDetails(tenantId, versionId) {
  const [vRows] = await pool.query(
    `SELECT * FROM tprm_questionnaire_versions
     WHERE id = ? AND (tenant_id IS NULL OR tenant_id = ?)`,
    [Number(versionId), tenantId]
  );
  if (vRows.length === 0) {
    throw createHttpError('Questionnaire version not found', 404);
  }
  const version = vRows[0];

  const [sections] = await pool.query(
    `SELECT * FROM tprm_questionnaire_sections WHERE version_id = ? ORDER BY section_order ASC`,
    [version.id]
  );
  const [questions] = await pool.query(
    `SELECT * FROM tprm_questionnaire_questions WHERE version_id = ? ORDER BY question_number ASC`,
    [version.id]
  );

  const countBySection = new Map();
  for (const q of questions) {
    countBySection.set(q.section_id, (countBySection.get(q.section_id) || 0) + 1);
  }

  return {
    version: {
      ...version,
      document_control: safeJsonParse(version.document_control_json, {}),
      instructions: safeJsonParse(version.instructions_json, []),
    },
    sections: sections.map((s) => ({
      ...s,
      question_count: countBySection.get(s.id) || 0,
    })),
    questions: questions.map((q) => ({
      ...q,
      status_options: safeJsonParse(q.status_options_json, VALID_VENDOR_STATUSES),
      risk_rating_options: safeJsonParse(q.risk_rating_options_json, VALID_RISK_RATINGS),
    })),
  };
}

async function createQuestionBankVersion(actingUserId, tenantId, data, reqContext = {}) {
  const versionLabel = String(data.version_label || '').trim();
  if (!versionLabel) {
    throw createHttpError('version_label is required (e.g. 2.1 or 3.0)', 400);
  }
  if (versionLabel === '2.0' && (!data.template_code || data.template_code === 'PRAYOGBHARTI_TPRA')) {
    throw createHttpError('Version 2.0 is reserved for the immutable official PrayogBharti baseline', 400);
  }

  const sourceVersionId = data.clone_from_version_id ? Number(data.clone_from_version_id) : null;
  const templateCode = String(data.template_code || 'PRAYOGBHARTI_TPRA').trim().toUpperCase();
  const scopeKey = `TENANT_${tenantId}`;

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();

    const [dup] = await connection.query(
      `SELECT id FROM tprm_questionnaire_versions WHERE scope_key = ? AND template_code = ? AND version_label = ?`,
      [scopeKey, templateCode, versionLabel]
    );
    if (dup.length > 0) {
      throw createHttpError(`Version ${versionLabel} already exists for template ${templateCode}`, 409);
    }

    let sourceDetails = null;
    if (sourceVersionId) {
      const [sRows] = await connection.query(
        `SELECT * FROM tprm_questionnaire_versions WHERE id = ? AND (tenant_id IS NULL OR tenant_id = ?)`,
        [sourceVersionId, tenantId]
      );
      if (sRows.length === 0) {
        throw createHttpError('Source questionnaire version not found', 404);
      }
      sourceDetails = sRows[0];
    }

    const [ins] = await connection.query(
      `INSERT INTO tprm_questionnaire_versions
        (tenant_id, scope_key, template_code, version_label, title, organisation, classification, owner_name, approved_by, distribution, document_control_json, instructions_json, is_official, is_locked, status, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?, ?)`,
      [
        tenantId,
        scopeKey,
        templateCode,
        versionLabel,
        data.title || sourceDetails?.title || 'Third Party Vendor Security & Privacy Assessment Questionnaire',
        data.organisation || sourceDetails?.organisation || 'PrayogBharti Foundation',
        data.classification || sourceDetails?.classification || 'Confidential',
        data.owner_name || sourceDetails?.owner_name || 'GRC / Information Security Team',
        data.approved_by || sourceDetails?.approved_by || null,
        data.distribution || sourceDetails?.distribution || 'GRC, InfoSec, Procurement & Legal Teams',
        sourceDetails?.document_control_json || JSON.stringify({}),
        sourceDetails?.instructions_json || JSON.stringify([]),
        ['DRAFT', 'ACTIVE'].includes(data.status) ? data.status : 'DRAFT',
        actingUserId,
      ]
    );
    const newVersionId = ins.insertId;

    if (sourceDetails) {
      const [srcSections] = await connection.query(
        `SELECT * FROM tprm_questionnaire_sections WHERE version_id = ? ORDER BY section_order ASC`,
        [sourceDetails.id]
      );
      const secIdMap = new Map();
      for (const sec of srcSections) {
        const [secIns] = await connection.query(
          `INSERT INTO tprm_questionnaire_sections (version_id, section_order, title, description)
           VALUES (?, ?, ?, ?)`,
          [newVersionId, sec.section_order, sec.title, sec.description]
        );
        secIdMap.set(sec.id, secIns.insertId);
      }

      const [srcQuestions] = await connection.query(
        `SELECT * FROM tprm_questionnaire_questions WHERE version_id = ? ORDER BY question_number ASC`,
        [sourceDetails.id]
      );
      for (const q of srcQuestions) {
        await connection.query(
          `INSERT INTO tprm_questionnaire_questions
            (version_id, section_id, question_number, section_title, question_text, evidence_expected, status_options_json, risk_rating_options_json, is_required, excel_row)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            newVersionId,
            secIdMap.get(q.section_id),
            q.question_number,
            q.section_title,
            q.question_text,
            q.evidence_expected,
            q.status_options_json,
            q.risk_rating_options_json,
            q.is_required,
            q.excel_row,
          ]
        );
      }
    }

    await connection.commit();
    await logSystemEvent(
      tenantId,
      actingUserId,
      null,
      'CREATE_QUESTIONNAIRE_VERSION',
      'TPRM',
      'QUESTIONNAIRE_VERSION',
      newVersionId,
      { templateCode, versionLabel, clonedFrom: sourceVersionId },
      reqContext
    );
    return getQuestionBankVersionDetails(tenantId, newVersionId);
  } catch (err) {
    await connection.rollback();
    throw err;
  } finally {
    connection.release();
  }
}

async function updateQuestionBankVersion(actingUserId, tenantId, versionId, data) {
  const [rows] = await pool.query(
    `SELECT * FROM tprm_questionnaire_versions WHERE id = ? AND (tenant_id IS NULL OR tenant_id = ?)`,
    [Number(versionId), tenantId]
  );
  if (rows.length === 0) {
    throw createHttpError('Questionnaire version not found', 404);
  }
  const version = rows[0];
  if (version.is_official || version.is_locked || version.tenant_id === null) {
    throw createHttpError('Official Questionnaire V2.0 is locked and cannot be modified. Clone it to create a custom future version.', 403);
  }

  const updates = [];
  const params = [];
  if (data.title !== undefined) {
    updates.push('title = ?');
    params.push(String(data.title).trim());
  }
  if (data.status !== undefined) {
    if (!['DRAFT', 'ACTIVE', 'ARCHIVED'].includes(data.status)) {
      throw createHttpError('Invalid version status', 400);
    }
    updates.push('status = ?');
    params.push(data.status);
  }

  if (updates.length > 0) {
    params.push(version.id, tenantId);
    await pool.query(
      `UPDATE tprm_questionnaire_versions SET ${updates.join(', ')} WHERE id = ? AND tenant_id = ?`,
      params
    );
  }

  return getQuestionBankVersionDetails(tenantId, version.id);
}

async function addQuestionToVersion(actingUserId, tenantId, versionId, data) {
  const [rows] = await pool.query(
    `SELECT * FROM tprm_questionnaire_versions WHERE id = ? AND (tenant_id IS NULL OR tenant_id = ?)`,
    [Number(versionId), tenantId]
  );
  if (rows.length === 0) {
    throw createHttpError('Questionnaire version not found', 404);
  }
  const version = rows[0];
  if (version.is_official || version.is_locked || version.tenant_id === null) {
    throw createHttpError('Official Questionnaire V2.0 is locked and cannot be modified. Clone it to add questions.', 403);
  }

  const questionText = String(data.question_text || '').trim();
  if (!questionText) {
    throw createHttpError('question_text is required', 400);
  }

  let sectionId = data.section_id ? Number(data.section_id) : null;
  let sectionTitle = String(data.section_title || '').trim();

  if (sectionId) {
    const [secRows] = await pool.query(
      `SELECT * FROM tprm_questionnaire_sections WHERE id = ? AND version_id = ?`,
      [sectionId, version.id]
    );
    if (secRows.length === 0) {
      throw createHttpError('Target section not found in this questionnaire version', 404);
    }
    sectionTitle = secRows[0].title;
  } else {
    if (!sectionTitle) {
      throw createHttpError('section_id or section_title is required', 400);
    }
    const [existingSec] = await pool.query(
      `SELECT * FROM tprm_questionnaire_sections WHERE version_id = ? AND title = ?`,
      [version.id, sectionTitle]
    );
    if (existingSec.length > 0) {
      sectionId = existingSec[0].id;
    } else {
      const [[maxOrd]] = await pool.query(
        `SELECT COALESCE(MAX(section_order), 0) AS max_order FROM tprm_questionnaire_sections WHERE version_id = ?`,
        [version.id]
      );
      const [secIns] = await pool.query(
        `INSERT INTO tprm_questionnaire_sections (version_id, section_order, title) VALUES (?, ?, ?)`,
        [version.id, Number(maxOrd.max_order) + 1, sectionTitle]
      );
      sectionId = secIns.insertId;
    }
  }

  const [[maxQ]] = await pool.query(
    `SELECT COALESCE(MAX(question_number), 0) AS max_q FROM tprm_questionnaire_questions WHERE version_id = ?`,
    [version.id]
  );
  const nextNum = data.question_number ? Number(data.question_number) : Number(maxQ.max_q) + 1;

  const [qIns] = await pool.query(
    `INSERT INTO tprm_questionnaire_questions
      (version_id, section_id, question_number, section_title, question_text, evidence_expected, status_options_json, risk_rating_options_json, is_required)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      version.id,
      sectionId,
      nextNum,
      sectionTitle,
      questionText,
      data.evidence_expected || null,
      JSON.stringify(VALID_VENDOR_STATUSES),
      JSON.stringify(VALID_RISK_RATINGS),
      data.is_required === false ? 0 : 1,
    ]
  );

  const [created] = await pool.query(`SELECT * FROM tprm_questionnaire_questions WHERE id = ?`, [qIns.insertId]);
  return created[0];
}

// ==========================================
// TPRM QUESTIONNAIRE V2.0 ASSESSMENT WORKFLOW
// ==========================================
function canUserAccessAssessment(user, assessment) {
  if (isInternalViewer(user)) return true;
  if (!user || !assessment) return false;
  const assignedById =
    assessment.vendor_respondent_user_id &&
    Number(assessment.vendor_respondent_user_id) === Number(user.userId);
  const assignedByEmail =
    assessment.vendor_respondent_email &&
    user.email &&
    String(assessment.vendor_respondent_email).toLowerCase() === String(user.email).toLowerCase();
  if (!assignedById && !assignedByEmail) return false;
  if (assessment.status === 'DRAFT') return false; // Unshared draft stays internal until shared
  return true;
}

async function listAssessments(user, tenantId, filters = {}) {
  const internal = isInternalViewer(user);
  let query = `
    SELECT a.*,
           v.vendor_name,
           v.vendor_code,
           v.vendor_type,
           v.risk_classification AS vendor_risk_classification,
           qv.version_label AS questionnaire_version_label,
           qv.title AS questionnaire_title,
           (SELECT COUNT(*) FROM tprm_questionnaire_questions qq WHERE qq.version_id = a.questionnaire_version_id) AS total_questions,
           (SELECT COUNT(*) FROM tprm_assessment_responses ar WHERE ar.assessment_id = a.id AND ar.vendor_status IS NOT NULL) AS answered_questions,
           (SELECT COUNT(*) FROM tprm_assessment_responses ar WHERE ar.assessment_id = a.id AND ar.evaluator_risk_rating IS NOT NULL) AS rated_questions,
           (SELECT COUNT(*) FROM tprm_question_evidence qe WHERE qe.assessment_id = a.id AND qe.deleted_at IS NULL) AS evidence_count
    FROM tprm_assessments a
    JOIN vendors v ON v.id = a.vendor_id AND v.deleted_at IS NULL
    LEFT JOIN tprm_questionnaire_versions qv ON qv.id = a.questionnaire_version_id
    WHERE a.tenant_id = ? AND a.assessment_mode = 'QUESTIONNAIRE_V2'
  `;
  const params = [tenantId];

  if (!internal) {
    query += ` AND a.status != 'DRAFT' AND (a.vendor_respondent_user_id = ? OR LOWER(a.vendor_respondent_email) = LOWER(?))`;
    params.push(Number(user.userId), user.email || '');
  }

  if (filters.vendor_id) {
    query += ` AND a.vendor_id = ?`;
    params.push(Number(filters.vendor_id));
  }
  if (filters.status) {
    query += ` AND a.status = ?`;
    params.push(filters.status);
  }
  if (filters.search) {
    const s = `%${String(filters.search).trim()}%`;
    query += ` AND (a.assessment_number LIKE ? OR v.vendor_name LIKE ? OR a.application_name LIKE ?)`;
    params.push(s, s, s);
  }

  query += ` ORDER BY a.id DESC`;
  const [rows] = await pool.query(query, params);
  return rows;
}

async function createQuestionnaireAssessment(actingUserId, tenantId, data, reqContext = {}) {
  if (!data.vendor_id) {
    throw createHttpError('vendor_id is required', 400);
  }

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();

    const [vRows] = await connection.query(
      `SELECT * FROM vendors WHERE id = ? AND tenant_id = ? AND deleted_at IS NULL`,
      [Number(data.vendor_id), tenantId]
    );
    if (vRows.length === 0) {
      throw createHttpError('Vendor not found in tenant', 404);
    }
    const vendor = vRows[0];

    let versionId = data.questionnaire_version_id ? Number(data.questionnaire_version_id) : null;
    if (versionId) {
      const [qvRows] = await connection.query(
        `SELECT * FROM tprm_questionnaire_versions
         WHERE id = ? AND (tenant_id IS NULL OR tenant_id = ?) AND status != 'ARCHIVED'`,
        [versionId, tenantId]
      );
      if (qvRows.length === 0) {
        throw createHttpError('Questionnaire version not found or archived', 404);
      }
    } else {
      const [defaultQv] = await connection.query(
        `SELECT id FROM tprm_questionnaire_versions
         WHERE template_code = 'PRAYOGBHARTI_TPRA' AND version_label = '2.0' AND (tenant_id IS NULL OR tenant_id = ?)
         ORDER BY is_official DESC LIMIT 1`,
        [tenantId]
      );
      if (defaultQv.length === 0) {
        throw createHttpError('Official PrayogBharti V2.0 questionnaire baseline is not seeded', 500);
      }
      versionId = defaultQv[0].id;
    }

    let respondentUser = null;
    if (data.vendor_respondent_user_id) {
      respondentUser = await verifyTenantUser(connection, tenantId, data.vendor_respondent_user_id, 'Vendor respondent');
    }
    let spocUser = null;
    if (data.evaluator_spoc_user_id) {
      spocUser = await verifyTenantUser(connection, tenantId, data.evaluator_spoc_user_id, 'Evaluator SPOC');
    }

    const respondentName =
      String(data.vendor_respondent_name || '').trim() ||
      (respondentUser ? `${respondentUser.first_name || ''} ${respondentUser.last_name || ''}`.trim() : null);
    const respondentEmail =
      String(data.vendor_respondent_email || '').trim() ||
      (respondentUser ? respondentUser.email : vendor.contact_email || null);

    const spocName =
      String(data.evaluator_spoc_name || '').trim() ||
      (spocUser ? `${spocUser.first_name || ''} ${spocUser.last_name || ''}`.trim() : null);
    const spocEmail =
      String(data.evaluator_spoc_email || '').trim() ||
      (spocUser ? spocUser.email : null);

    const evaluationDate = normalizeOptionalDate(data.evaluation_date, 'evaluation_date') || null;
    const shareImmediately = Boolean(data.share_immediately);
    const initialStatus = shareImmediately ? 'SHARED_WITH_VENDOR' : 'DRAFT';
    const assessmentNumber = `TPRA-${Date.now()}`;

    const [ins] = await connection.query(
      `INSERT INTO tprm_assessments
        (tenant_id, assessment_number, vendor_id, assessment_mode, questionnaire_version_id,
         application_name, vendor_address, scope_of_work, contract_period,
         vendor_respondent_user_id, vendor_respondent_name, vendor_respondent_email,
         evaluator_spoc_user_id, evaluator_spoc_name, evaluator_spoc_department, evaluator_spoc_email,
         evaluation_date, status, shared_at, created_by)
       VALUES (?, ?, ?, 'QUESTIONNAIRE_V2', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        tenantId,
        assessmentNumber,
        vendor.id,
        versionId,
        String(data.application_name || vendor.services_provided || 'Target Application').trim(),
        data.vendor_address ? String(data.vendor_address).trim() : null,
        data.scope_of_work ? String(data.scope_of_work).trim() : null,
        data.contract_period ? String(data.contract_period).trim() : null,
        respondentUser ? respondentUser.id : null,
        respondentName,
        respondentEmail,
        spocUser ? spocUser.id : actingUserId,
        spocName,
        data.evaluator_spoc_department ? String(data.evaluator_spoc_department).trim() : 'GRC / Information Security',
        spocEmail,
        evaluationDate,
        initialStatus,
        shareImmediately ? new Date() : null,
        actingUserId,
      ]
    );

    const assessmentId = ins.insertId;
    await recordAssessmentHistory(connection, {
      tenant_id: tenantId,
      assessment_id: assessmentId,
      action: 'ASSESSMENT_CREATED',
      to_status: initialStatus,
      performed_by: actingUserId,
      details: `Created assessment ${assessmentNumber} against questionnaire version #${versionId}`,
    });

    if (shareImmediately) {
      await recordAssessmentHistory(connection, {
        tenant_id: tenantId,
        assessment_id: assessmentId,
        action: 'SHARED_WITH_VENDOR',
        from_status: 'DRAFT',
        to_status: 'SHARED_WITH_VENDOR',
        performed_by: actingUserId,
        details: `Shared with vendor respondent ${respondentEmail || 'assigned user'}`,
      });
    }

    await connection.commit();
    await logSystemEvent(
      tenantId,
      actingUserId,
      null,
      'CREATE_TPRM_QUESTIONNAIRE_ASSESSMENT',
      'TPRM',
      'TPRM_ASSESSMENT',
      assessmentId,
      { assessmentNumber, versionId, vendorId: vendor.id },
      reqContext
    );

    return getQuestionnaireAssessmentById({ userId: actingUserId, roles: ['SYSTEM_ADMIN'] }, tenantId, assessmentId);
  } catch (err) {
    await connection.rollback();
    throw err;
  } finally {
    connection.release();
  }
}

async function getQuestionnaireAssessmentById(user, tenantId, assessmentId) {
  const [rows] = await pool.query(
    `SELECT a.*,
            v.vendor_name, v.vendor_code, v.vendor_type, v.contact_email AS vendor_contact_email, v.risk_classification AS vendor_risk_classification,
            qv.template_code, qv.version_label, qv.title AS questionnaire_title, qv.organisation, qv.classification,
            qv.owner_name AS qv_owner_name, qv.approved_by AS qv_approved_by, qv.distribution AS qv_distribution,
            qv.document_control_json, qv.instructions_json, qv.is_official
     FROM tprm_assessments a
     JOIN vendors v ON v.id = a.vendor_id AND v.deleted_at IS NULL
     LEFT JOIN tprm_questionnaire_versions qv ON qv.id = a.questionnaire_version_id
     WHERE a.id = ? AND a.tenant_id = ?`,
    [Number(assessmentId), tenantId]
  );
  if (rows.length === 0) {
    throw createHttpError('TPRM assessment not found', 404);
  }

  const assessment = rows[0];
  if (!canUserAccessAssessment(user, assessment)) {
    throw createHttpError('Forbidden: You are not assigned to this vendor assessment', 403);
  }

  const versionId = assessment.questionnaire_version_id;
  const [sections] = versionId
    ? await pool.query(`SELECT * FROM tprm_questionnaire_sections WHERE version_id = ? ORDER BY section_order ASC`, [versionId])
    : [[]];
  const [questions] = versionId
    ? await pool.query(`SELECT * FROM tprm_questionnaire_questions WHERE version_id = ? ORDER BY question_number ASC`, [versionId])
    : [[]];
  const [responses] = await pool.query(
    `SELECT * FROM tprm_assessment_responses WHERE assessment_id = ? AND tenant_id = ?`,
    [assessment.id, tenantId]
  );
  const [evidenceRows] = await pool.query(
    `SELECT qe.*, u.email AS uploaded_by_email, CONCAT(u.first_name, ' ', u.last_name) AS uploaded_by_name
     FROM tprm_question_evidence qe
     LEFT JOIN users u ON u.id = qe.uploaded_by
     WHERE qe.assessment_id = ? AND qe.tenant_id = ? AND qe.deleted_at IS NULL
     ORDER BY qe.id DESC`,
    [assessment.id, tenantId]
  );
  const [history] = await pool.query(
    `SELECT h.*, u.email AS performer_email, CONCAT(u.first_name, ' ', u.last_name) AS performer_name
     FROM tprm_assessment_history h
     LEFT JOIN users u ON u.id = h.performed_by
     WHERE h.assessment_id = ? AND h.tenant_id = ?
     ORDER BY h.id DESC LIMIT 100`,
    [assessment.id, tenantId]
  );

  const responseByQId = new Map();
  for (const r of responses) {
    responseByQId.set(r.question_id, r);
  }

  const evidenceByQId = new Map();
  for (const ev of evidenceRows) {
    if (!evidenceByQId.has(ev.question_id)) evidenceByQId.set(ev.question_id, []);
    evidenceByQId.get(ev.question_id).push(ev);
  }

  const vendorStatusCounts = { Yes: 0, No: 0, Partial: 0, 'Not Applicable': 0, Unanswered: 0 };
  const riskRatingCounts = { High: 0, Medium: 0, Low: 0, 'No Risk': 0, Unrated: 0 };
  const sectionQuestionCounts = new Map();
  const sectionAnsweredCounts = new Map();

  const items = questions.map((q) => {
    const resp = responseByQId.get(q.id) || null;
    const qEvidence = evidenceByQId.get(q.id) || [];

    sectionQuestionCounts.set(q.section_id, (sectionQuestionCounts.get(q.section_id) || 0) + 1);
    if (resp?.vendor_status) {
      vendorStatusCounts[resp.vendor_status] = (vendorStatusCounts[resp.vendor_status] || 0) + 1;
      sectionAnsweredCounts.set(q.section_id, (sectionAnsweredCounts.get(q.section_id) || 0) + 1);
    } else {
      vendorStatusCounts.Unanswered += 1;
    }

    if (resp?.evaluator_risk_rating) {
      riskRatingCounts[resp.evaluator_risk_rating] = (riskRatingCounts[resp.evaluator_risk_rating] || 0) + 1;
    } else {
      riskRatingCounts.Unrated += 1;
    }

    return {
      question_id: q.id,
      section_id: q.section_id,
      question_number: q.question_number,
      section_title: q.section_title,
      question_text: q.question_text,
      evidence_expected: q.evidence_expected,
      is_required: Boolean(q.is_required),
      status_options: safeJsonParse(q.status_options_json, VALID_VENDOR_STATUSES),
      risk_rating_options: safeJsonParse(q.risk_rating_options_json, VALID_RISK_RATINGS),
      vendor_status: resp?.vendor_status || null,
      vendor_response: resp?.vendor_response || '',
      vendor_updated_at: resp?.vendor_updated_at || null,
      evaluator_risk_rating: resp?.evaluator_risk_rating || null,
      evaluator_conclusion: resp?.evaluator_conclusion || '',
      evaluator_updated_at: resp?.evaluator_updated_at || null,
      evidence: qEvidence,
    };
  });

  const totalQuestions = questions.length;
  const answeredCount = totalQuestions - vendorStatusCounts.Unanswered;
  const ratedCount = totalQuestions - riskRatingCounts.Unrated;
  const canEval = isEvaluatorWriter(user);
  const canAuditor = isAuditorOnly(user);

  return {
    assessment: {
      ...assessment,
      total_questions: totalQuestions,
      answered_count: answeredCount,
      rated_count: ratedCount,
      evidence_count: evidenceRows.length,
      progress_percent: totalQuestions > 0 ? Math.round((answeredCount / totalQuestions) * 100) : 0,
      vendor_status_breakdown: vendorStatusCounts,
      risk_rating_breakdown: riskRatingCounts,
    },
    version: {
      id: versionId,
      template_code: assessment.template_code,
      version_label: assessment.version_label,
      title: assessment.questionnaire_title,
      organisation: assessment.organisation,
      classification: assessment.classification,
      is_official: Boolean(assessment.is_official),
      document_control: safeJsonParse(assessment.document_control_json, {}),
      instructions: safeJsonParse(assessment.instructions_json, []),
    },
    sections: sections.map((s) => ({
      ...s,
      question_count: sectionQuestionCounts.get(s.id) || 0,
      answered_count: sectionAnsweredCounts.get(s.id) || 0,
    })),
    items,
    history,
    permissions: {
      is_evaluator: canEval,
      is_read_only_auditor: canAuditor,
      is_vendor_respondent: !isInternalViewer(user),
      can_edit_vendor_responses:
        !canAuditor &&
        ['SHARED_WITH_VENDOR', 'IN_PROGRESS', 'REJECTED'].includes(assessment.status) &&
        (canEval || !isInternalViewer(user)),
      can_edit_evaluator_fields: canEval && ['SUBMITTED', 'IN_REVIEW', 'APPROVED'].includes(assessment.status),
    },
  };
}

async function shareAssessment(actingUserId, tenantId, assessmentId, data = {}, reqContext = {}) {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [rows] = await connection.query(
      `SELECT * FROM tprm_assessments WHERE id = ? AND tenant_id = ? AND assessment_mode = 'QUESTIONNAIRE_V2' FOR UPDATE`,
      [Number(assessmentId), tenantId]
    );
    if (rows.length === 0) throw createHttpError('TPRM assessment not found', 404);
    const assessment = rows[0];
    if (['FINALIZED', 'APPROVED'].includes(assessment.status)) {
      throw createHttpError(`Cannot share assessment in status "${assessment.status}"`, 400);
    }

    let respondentUser = null;
    if (data.vendor_respondent_user_id) {
      respondentUser = await verifyTenantUser(connection, tenantId, data.vendor_respondent_user_id, 'Vendor respondent');
    }

    await connection.query(
      `UPDATE tprm_assessments
       SET status = 'SHARED_WITH_VENDOR',
           shared_at = COALESCE(shared_at, CURRENT_TIMESTAMP),
           vendor_respondent_user_id = COALESCE(?, vendor_respondent_user_id),
           vendor_respondent_name = COALESCE(?, vendor_respondent_name),
           vendor_respondent_email = COALESCE(?, vendor_respondent_email)
       WHERE id = ? AND tenant_id = ?`,
      [
        respondentUser ? respondentUser.id : null,
        data.vendor_respondent_name || (respondentUser ? `${respondentUser.first_name || ''} ${respondentUser.last_name || ''}`.trim() : null),
        data.vendor_respondent_email || (respondentUser ? respondentUser.email : null),
        assessment.id,
        tenantId,
      ]
    );

    await recordAssessmentHistory(connection, {
      tenant_id: tenantId,
      assessment_id: assessment.id,
      action: 'SHARED_WITH_VENDOR',
      from_status: assessment.status,
      to_status: 'SHARED_WITH_VENDOR',
      performed_by: actingUserId,
      details: 'Questionnaire shared with vendor respondent',
    });

    await connection.commit();
    await logSystemEvent(
      tenantId,
      actingUserId,
      null,
      'SHARE_TPRM_ASSESSMENT',
      'TPRM',
      'TPRM_ASSESSMENT',
      assessment.id,
      { from: assessment.status, to: 'SHARED_WITH_VENDOR' },
      reqContext
    );

    return getQuestionnaireAssessmentById({ userId: actingUserId, roles: ['SYSTEM_ADMIN'] }, tenantId, assessment.id);
  } catch (err) {
    await connection.rollback();
    throw err;
  } finally {
    connection.release();
  }
}

async function saveVendorResponses(user, tenantId, assessmentId, payload = {}, reqContext = {}) {
  if (isAuditorOnly(user)) {
    throw createHttpError('Forbidden: Auditor role has read-only access', 403);
  }

  const evaluatorAllowed = isEvaluatorWriter(user);
  const responsesInput = Array.isArray(payload.responses) ? payload.responses : [];

  // Security enforcement: Vendor respondents must NEVER submit evaluator risk ratings or conclusions
  if (!evaluatorAllowed) {
    if (
      payload.data_sensitivity !== undefined ||
      payload.overall_risk_outcome !== undefined ||
      payload.evaluator_conclusion !== undefined
    ) {
      throw createHttpError('Forbidden: Vendor respondents cannot modify evaluator risk ratings or conclusions', 403);
    }
    for (const r of responsesInput) {
      if (r.evaluator_risk_rating !== undefined || r.evaluator_conclusion !== undefined) {
        throw createHttpError('Forbidden: Vendor respondents cannot modify evaluator risk ratings or conclusions', 403);
      }
    }
  }

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();

    const [rows] = await connection.query(
      `SELECT * FROM tprm_assessments WHERE id = ? AND tenant_id = ? AND assessment_mode = 'QUESTIONNAIRE_V2' FOR UPDATE`,
      [Number(assessmentId), tenantId]
    );
    if (rows.length === 0) throw createHttpError('TPRM assessment not found', 404);
    const assessment = rows[0];

    if (!canUserAccessAssessment(user, assessment)) {
      throw createHttpError('Forbidden: You are not assigned to this vendor assessment', 403);
    }

    const editableStatuses = evaluatorAllowed
      ? ['DRAFT', 'SHARED_WITH_VENDOR', 'IN_PROGRESS', 'REJECTED']
      : ['SHARED_WITH_VENDOR', 'IN_PROGRESS', 'REJECTED'];

    if (!editableStatuses.includes(assessment.status)) {
      throw createHttpError(`Responses cannot be edited while assessment status is "${assessment.status}"`, 400);
    }

    const [validQs] = await connection.query(
      `SELECT id, question_number FROM tprm_questionnaire_questions WHERE version_id = ?`,
      [assessment.questionnaire_version_id]
    );
    const validQMap = new Map(validQs.map((q) => [q.id, q.question_number]));

    for (const item of responsesInput) {
      const qId = Number(item.question_id);
      if (!validQMap.has(qId)) {
        throw createHttpError(`Question ID ${item.question_id} does not belong to this assessment version`, 400);
      }
      if (item.vendor_status !== undefined && item.vendor_status !== null && item.vendor_status !== '') {
        if (!VALID_VENDOR_STATUSES.includes(item.vendor_status)) {
          throw createHttpError(`Invalid response status "${item.vendor_status}" for Q${validQMap.get(qId)}`, 400);
        }
      }
    }

    // Update vendor-filled Introduction metadata if provided
    const metaUpdates = [];
    const metaParams = [];
    for (const field of ['vendor_address', 'application_name', 'scope_of_work', 'contract_period', 'vendor_respondent_name', 'vendor_respondent_email']) {
      if (payload[field] !== undefined) {
        metaUpdates.push(`${field} = ?`);
        metaParams.push(payload[field] !== null ? String(payload[field]).trim() : null);
      }
    }

    const nextStatus =
      assessment.status === 'SHARED_WITH_VENDOR' || assessment.status === 'REJECTED'
        ? 'IN_PROGRESS'
        : assessment.status;
    metaUpdates.push('status = ?', 'last_saved_at = CURRENT_TIMESTAMP');
    metaParams.push(nextStatus, assessment.id, tenantId);

    await connection.query(
      `UPDATE tprm_assessments SET ${metaUpdates.join(', ')} WHERE id = ? AND tenant_id = ?`,
      metaParams
    );

    for (const item of responsesInput) {
      const qId = Number(item.question_id);
      const qNum = validQMap.get(qId);
      const vStatus = item.vendor_status && String(item.vendor_status).trim() !== '' ? item.vendor_status : null;
      const vResp = item.vendor_response !== undefined && item.vendor_response !== null ? String(item.vendor_response) : null;

      await connection.query(
        `INSERT INTO tprm_assessment_responses
          (tenant_id, assessment_id, question_id, question_number, vendor_status, vendor_response, vendor_updated_by, vendor_updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, NOW())
         ON DUPLICATE KEY UPDATE
           vendor_status = VALUES(vendor_status),
           vendor_response = VALUES(vendor_response),
           vendor_updated_by = VALUES(vendor_updated_by),
           vendor_updated_at = VALUES(vendor_updated_at)`,
        [tenantId, assessment.id, qId, qNum, vStatus, vResp, user.userId]
      );
    }

    await recordAssessmentHistory(connection, {
      tenant_id: tenantId,
      assessment_id: assessment.id,
      action: 'VENDOR_DRAFT_SAVED',
      from_status: assessment.status,
      to_status: nextStatus,
      performed_by: user.userId,
      details: `Saved ${responsesInput.length} question response(s)`,
    });

    await connection.commit();
    await logSystemEvent(
      tenantId,
      user.userId,
      user.email,
      'SAVE_TPRM_VENDOR_DRAFT',
      'TPRM',
      'TPRM_ASSESSMENT',
      assessment.id,
      { savedCount: responsesInput.length },
      reqContext
    );

    return getQuestionnaireAssessmentById(user, tenantId, assessment.id);
  } catch (err) {
    await connection.rollback();
    throw err;
  } finally {
    connection.release();
  }
}

async function submitVendorAssessment(user, tenantId, assessmentId, reqContext = {}) {
  if (isAuditorOnly(user)) {
    throw createHttpError('Forbidden: Auditor role cannot submit vendor assessments', 403);
  }

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();

    const [rows] = await connection.query(
      `SELECT * FROM tprm_assessments WHERE id = ? AND tenant_id = ? AND assessment_mode = 'QUESTIONNAIRE_V2' FOR UPDATE`,
      [Number(assessmentId), tenantId]
    );
    if (rows.length === 0) throw createHttpError('TPRM assessment not found', 404);
    const assessment = rows[0];

    if (!canUserAccessAssessment(user, assessment)) {
      throw createHttpError('Forbidden: You are not assigned to this vendor assessment', 403);
    }

    if (!['DRAFT', 'SHARED_WITH_VENDOR', 'IN_PROGRESS', 'REJECTED'].includes(assessment.status)) {
      throw createHttpError(`Cannot submit assessment from status "${assessment.status}"`, 400);
    }

    // Verify all required questions have a vendor_status
    const [missingRows] = await connection.query(
      `SELECT qq.question_number
       FROM tprm_questionnaire_questions qq
       LEFT JOIN tprm_assessment_responses ar
         ON ar.question_id = qq.id AND ar.assessment_id = ?
       WHERE qq.version_id = ? AND qq.is_required = 1 AND ar.vendor_status IS NULL
       ORDER BY qq.question_number ASC`,
      [assessment.id, assessment.questionnaire_version_id]
    );

    if (missingRows.length > 0) {
      const nums = missingRows.slice(0, 10).map((r) => `Q${r.question_number}`).join(', ');
      const suffix = missingRows.length > 10 ? ` (+${missingRows.length - 10} more)` : '';
      throw createHttpError(
        `Please complete all required questions before submitting (${missingRows.length} missing: ${nums}${suffix})`,
        400
      );
    }

    await connection.query(
      `UPDATE tprm_assessments
       SET status = 'SUBMITTED', submitted_at = CURRENT_TIMESTAMP, last_saved_at = CURRENT_TIMESTAMP
       WHERE id = ? AND tenant_id = ?`,
      [assessment.id, tenantId]
    );

    await recordAssessmentHistory(connection, {
      tenant_id: tenantId,
      assessment_id: assessment.id,
      action: 'ASSESSMENT_SUBMITTED',
      from_status: assessment.status,
      to_status: 'SUBMITTED',
      performed_by: user.userId,
      details: 'Vendor submitted completed questionnaire for PrayogBharti review',
    });

    await connection.commit();
    await logSystemEvent(
      tenantId,
      user.userId,
      user.email,
      'SUBMIT_TPRM_ASSESSMENT',
      'TPRM',
      'TPRM_ASSESSMENT',
      assessment.id,
      { from: assessment.status, to: 'SUBMITTED' },
      reqContext
    );

    return getQuestionnaireAssessmentById(user, tenantId, assessment.id);
  } catch (err) {
    await connection.rollback();
    throw err;
  } finally {
    connection.release();
  }
}

async function startEvaluatorReview(actingUserId, tenantId, assessmentId, reqContext = {}) {
  const [rows] = await pool.query(
    `SELECT * FROM tprm_assessments WHERE id = ? AND tenant_id = ? AND assessment_mode = 'QUESTIONNAIRE_V2'`,
    [Number(assessmentId), tenantId]
  );
  if (rows.length === 0) throw createHttpError('TPRM assessment not found', 404);
  const assessment = rows[0];
  if (!['SUBMITTED', 'IN_REVIEW'].includes(assessment.status)) {
    throw createHttpError(`Cannot start review while status is "${assessment.status}"`, 400);
  }

  await pool.query(
    `UPDATE tprm_assessments SET status = 'IN_REVIEW', reviewed_by = ?, reviewed_at = CURRENT_TIMESTAMP WHERE id = ? AND tenant_id = ?`,
    [actingUserId, assessment.id, tenantId]
  );

  await recordAssessmentHistory(pool, {
    tenant_id: tenantId,
    assessment_id: assessment.id,
    action: 'REVIEW_STARTED',
    from_status: assessment.status,
    to_status: 'IN_REVIEW',
    performed_by: actingUserId,
    details: 'Internal evaluator began response & evidence review',
  });

  await logSystemEvent(tenantId, actingUserId, null, 'START_TPRM_REVIEW', 'TPRM', 'TPRM_ASSESSMENT', assessment.id, {}, reqContext);
  return getQuestionnaireAssessmentById({ userId: actingUserId, roles: ['SYSTEM_ADMIN'] }, tenantId, assessment.id);
}

async function saveEvaluatorRatings(actingUserId, tenantId, assessmentId, payload = {}, reqContext = {}) {
  const evaluations = Array.isArray(payload.evaluations) ? payload.evaluations : [];

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();

    const [rows] = await connection.query(
      `SELECT * FROM tprm_assessments WHERE id = ? AND tenant_id = ? AND assessment_mode = 'QUESTIONNAIRE_V2' FOR UPDATE`,
      [Number(assessmentId), tenantId]
    );
    if (rows.length === 0) throw createHttpError('TPRM assessment not found', 404);
    const assessment = rows[0];

    if (!['SUBMITTED', 'IN_REVIEW', 'APPROVED'].includes(assessment.status)) {
      throw createHttpError(`Evaluator review is not allowed while assessment status is "${assessment.status}"`, 400);
    }

    const [validQs] = await connection.query(
      `SELECT id, question_number FROM tprm_questionnaire_questions WHERE version_id = ?`,
      [assessment.questionnaire_version_id]
    );
    const validQMap = new Map(validQs.map((q) => [q.id, q.question_number]));

    for (const item of evaluations) {
      const qId = Number(item.question_id);
      if (!validQMap.has(qId)) {
        throw createHttpError(`Question ID ${item.question_id} does not belong to this assessment`, 400);
      }
      if (item.evaluator_risk_rating !== undefined && item.evaluator_risk_rating !== null && item.evaluator_risk_rating !== '') {
        if (!VALID_RISK_RATINGS.includes(item.evaluator_risk_rating)) {
          throw createHttpError(`Invalid risk rating "${item.evaluator_risk_rating}" for Q${validQMap.get(qId)}`, 400);
        }
      }
    }

    if (payload.data_sensitivity && !VALID_DATA_SENSITIVITIES.includes(payload.data_sensitivity)) {
      throw createHttpError('Invalid data_sensitivity value', 400);
    }

    const nextStatus = assessment.status === 'SUBMITTED' ? 'IN_REVIEW' : assessment.status;
    await connection.query(
      `UPDATE tprm_assessments
       SET status = ?,
           reviewed_by = ?,
           reviewed_at = CURRENT_TIMESTAMP,
           data_sensitivity = COALESCE(?, data_sensitivity),
           evaluation_date = COALESCE(?, evaluation_date),
           evaluator_conclusion = COALESCE(?, evaluator_conclusion)
       WHERE id = ? AND tenant_id = ?`,
      [
        nextStatus,
        actingUserId,
        payload.data_sensitivity || null,
        normalizeOptionalDate(payload.evaluation_date, 'evaluation_date') || null,
        payload.evaluator_conclusion !== undefined ? String(payload.evaluator_conclusion || '').trim() : null,
        assessment.id,
        tenantId,
      ]
    );

    for (const item of evaluations) {
      const qId = Number(item.question_id);
      const qNum = validQMap.get(qId);
      const rating = item.evaluator_risk_rating && String(item.evaluator_risk_rating).trim() !== '' ? item.evaluator_risk_rating : null;
      const conc = item.evaluator_conclusion !== undefined && item.evaluator_conclusion !== null ? String(item.evaluator_conclusion) : null;

      await connection.query(
        `INSERT INTO tprm_assessment_responses
          (tenant_id, assessment_id, question_id, question_number, evaluator_risk_rating, evaluator_conclusion, evaluator_updated_by, evaluator_updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, NOW())
         ON DUPLICATE KEY UPDATE
           evaluator_risk_rating = VALUES(evaluator_risk_rating),
           evaluator_conclusion = VALUES(evaluator_conclusion),
           evaluator_updated_by = VALUES(evaluator_updated_by),
           evaluator_updated_at = VALUES(evaluator_updated_at)`,
        [tenantId, assessment.id, qId, qNum, rating, conc, actingUserId]
      );
    }

    await recordAssessmentHistory(connection, {
      tenant_id: tenantId,
      assessment_id: assessment.id,
      action: 'EVALUATION_SAVED',
      from_status: assessment.status,
      to_status: nextStatus,
      performed_by: actingUserId,
      details: `Saved evaluator risk ratings/conclusions for ${evaluations.length} question(s)`,
    });

    await connection.commit();
    await logSystemEvent(tenantId, actingUserId, null, 'EVALUATE_TPRM_ASSESSMENT', 'TPRM', 'TPRM_ASSESSMENT', assessment.id, { count: evaluations.length }, reqContext);

    return getQuestionnaireAssessmentById({ userId: actingUserId, roles: ['SYSTEM_ADMIN'] }, tenantId, assessment.id);
  } catch (err) {
    await connection.rollback();
    throw err;
  } finally {
    connection.release();
  }
}

async function finalizeAssessment(actingUserId, tenantId, assessmentId, payload = {}, reqContext = {}) {
  const decision = payload.decision === 'REJECTED' ? 'REJECTED' : 'FINALIZED';
  const overallOutcome = payload.overall_risk_outcome;
  const overallConclusion = String(payload.evaluator_conclusion || '').trim();

  if (decision === 'FINALIZED') {
    if (!overallOutcome || !VALID_RISK_RATINGS.includes(overallOutcome)) {
      throw createHttpError(`overall_risk_outcome is required when finalizing (${VALID_RISK_RATINGS.join(', ')})`, 400);
    }
  } else if (!overallConclusion) {
    throw createHttpError('evaluator_conclusion reason is required when returning assessment to vendor', 400);
  }

  if (payload.data_sensitivity && !VALID_DATA_SENSITIVITIES.includes(payload.data_sensitivity)) {
    throw createHttpError('Invalid data_sensitivity value', 400);
  }

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();

    const [rows] = await connection.query(
      `SELECT * FROM tprm_assessments WHERE id = ? AND tenant_id = ? AND assessment_mode = 'QUESTIONNAIRE_V2' FOR UPDATE`,
      [Number(assessmentId), tenantId]
    );
    if (rows.length === 0) throw createHttpError('TPRM assessment not found', 404);
    const assessment = rows[0];

    if (!['SUBMITTED', 'IN_REVIEW', 'APPROVED'].includes(assessment.status)) {
      throw createHttpError(`Cannot finalize or return assessment from status "${assessment.status}"`, 400);
    }

    const mappedVendorRisk = overallOutcome ? mapOutcomeToVendorRiskEnum(overallOutcome) : assessment.risk_level;

    await connection.query(
      `UPDATE tprm_assessments
       SET status = ?,
           overall_risk_outcome = COALESCE(?, overall_risk_outcome),
           risk_level = COALESCE(?, risk_level),
           data_sensitivity = COALESCE(?, data_sensitivity),
           evaluator_conclusion = COALESCE(?, evaluator_conclusion),
           reviewed_by = COALESCE(reviewed_by, ?),
           reviewed_at = COALESCE(reviewed_at, CURRENT_TIMESTAMP),
           evaluation_date = COALESCE(evaluation_date, CURDATE()),
           finalized_by = CASE WHEN ? = 'FINALIZED' THEN ? ELSE NULL END,
           finalized_at = CASE WHEN ? = 'FINALIZED' THEN CURRENT_TIMESTAMP ELSE NULL END
       WHERE id = ? AND tenant_id = ?`,
      [
        decision,
        overallOutcome || null,
        mappedVendorRisk,
        payload.data_sensitivity || null,
        overallConclusion || null,
        actingUserId,
        decision,
        actingUserId,
        decision,
        assessment.id,
        tenantId,
      ]
    );

    if (decision === 'FINALIZED' && mappedVendorRisk) {
      await connection.query(
        `UPDATE vendors SET risk_classification = ? WHERE id = ? AND tenant_id = ?`,
        [mappedVendorRisk, assessment.vendor_id, tenantId]
      );
    }

    await recordAssessmentHistory(connection, {
      tenant_id: tenantId,
      assessment_id: assessment.id,
      action: decision === 'FINALIZED' ? 'ASSESSMENT_FINALIZED' : 'ASSESSMENT_RETURNED',
      from_status: assessment.status,
      to_status: decision,
      performed_by: actingUserId,
      details:
        decision === 'FINALIZED'
          ? `Finalized with overall risk outcome "${overallOutcome}"`
          : `Returned to vendor: ${overallConclusion}`,
    });

    await connection.commit();
    await logSystemEvent(
      tenantId,
      actingUserId,
      null,
      decision === 'FINALIZED' ? 'FINALIZE_TPRM_ASSESSMENT' : 'RETURN_TPRM_ASSESSMENT',
      'TPRM',
      'TPRM_ASSESSMENT',
      assessment.id,
      { decision, overallOutcome },
      reqContext
    );

    return getQuestionnaireAssessmentById({ userId: actingUserId, roles: ['SYSTEM_ADMIN'] }, tenantId, assessment.id);
  } catch (err) {
    await connection.rollback();
    throw err;
  } finally {
    connection.release();
  }
}

// ==========================================
// QUESTION-LEVEL EVIDENCE MANAGEMENT
// ==========================================
async function uploadQuestionEvidence({ user, tenantId, assessmentId, questionId, file, reqContext = {} }) {
  if (isAuditorOnly(user)) {
    throw createHttpError('Forbidden: Auditor role cannot upload evidence', 403);
  }

  const [aRows] = await pool.query(
    `SELECT * FROM tprm_assessments WHERE id = ? AND tenant_id = ? AND assessment_mode = 'QUESTIONNAIRE_V2'`,
    [Number(assessmentId), tenantId]
  );
  if (aRows.length === 0) throw createHttpError('TPRM assessment not found', 404);
  const assessment = aRows[0];

  if (!canUserAccessAssessment(user, assessment)) {
    throw createHttpError('Forbidden: You are not assigned to this vendor assessment', 403);
  }
  if (['FINALIZED', 'APPROVED'].includes(assessment.status)) {
    throw createHttpError(`Cannot attach evidence while assessment status is "${assessment.status}"`, 400);
  }

  const [qRows] = await pool.query(
    `SELECT id, question_number FROM tprm_questionnaire_questions WHERE id = ? AND version_id = ?`,
    [Number(questionId), assessment.questionnaire_version_id]
  );
  if (qRows.length === 0) {
    throw createHttpError('Question not found in assessment questionnaire version', 404);
  }
  const question = qRows[0];

  const saved = persistUploadedFile({
    file,
    category: 'tprm',
    tenantId,
    rules: TPRM_EVIDENCE_RULES,
  });

  try {
    const [ins] = await pool.query(
      `INSERT INTO tprm_question_evidence
        (tenant_id, assessment_id, question_id, question_number, original_file_name, stored_file_name, storage_path, mime_type, file_extension, file_size_bytes, checksum_sha256, uploaded_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        tenantId,
        assessment.id,
        question.id,
        question.question_number,
        saved.originalFileName,
        saved.storedFileName,
        saved.storagePath,
        saved.mimeType,
        saved.fileExtension,
        saved.fileSizeBytes,
        saved.checksumSha256,
        user.userId,
      ]
    );

    await recordAssessmentHistory(pool, {
      tenant_id: tenantId,
      assessment_id: assessment.id,
      question_id: question.id,
      action: 'EVIDENCE_UPLOADED',
      performed_by: user.userId,
      details: `Q${question.question_number}: Uploaded "${saved.originalFileName}" (${saved.fileSizeBytes} bytes)`,
    });

    await logSystemEvent(
      tenantId,
      user.userId,
      user.email,
      'UPLOAD_TPRM_EVIDENCE',
      'TPRM',
      'TPRM_QUESTION_EVIDENCE',
      ins.insertId,
      { assessmentId: assessment.id, questionId: question.id, fileName: saved.originalFileName },
      reqContext
    );

    const [evRows] = await pool.query(`SELECT * FROM tprm_question_evidence WHERE id = ?`, [ins.insertId]);
    return evRows[0];
  } catch (err) {
    removeStoredFile(saved.storagePath);
    throw err;
  }
}

async function getQuestionEvidenceForDownload(user, tenantId, assessmentId, evidenceId, reqContext = {}) {
  const [aRows] = await pool.query(
    `SELECT * FROM tprm_assessments WHERE id = ? AND tenant_id = ?`,
    [Number(assessmentId), tenantId]
  );
  if (aRows.length === 0) throw createHttpError('TPRM assessment not found', 404);
  if (!canUserAccessAssessment(user, aRows[0])) {
    throw createHttpError('Forbidden: You are not assigned to this vendor assessment', 403);
  }

  const [rows] = await pool.query(
    `SELECT * FROM tprm_question_evidence
     WHERE id = ? AND assessment_id = ? AND tenant_id = ? AND deleted_at IS NULL`,
    [Number(evidenceId), Number(assessmentId), tenantId]
  );
  if (rows.length === 0) throw createHttpError('Evidence attachment not found', 404);

  const evidence = rows[0];
  const fullPath = resolveSafeStoragePath(evidence.storage_path);
  if (!fullPath) {
    throw createHttpError('Evidence file missing from secure storage', 404);
  }

  await logSystemEvent(
    tenantId,
    user.userId,
    user.email,
    'DOWNLOAD_TPRM_EVIDENCE',
    'TPRM',
    'TPRM_QUESTION_EVIDENCE',
    evidence.id,
    { fileName: evidence.original_file_name },
    reqContext
  );
  return { evidence, fullPath };
}

async function deleteQuestionEvidence(user, tenantId, assessmentId, evidenceId, reqContext = {}) {
  if (isAuditorOnly(user)) {
    throw createHttpError('Forbidden: Auditor role cannot delete evidence', 403);
  }

  const [aRows] = await pool.query(
    `SELECT * FROM tprm_assessments WHERE id = ? AND tenant_id = ?`,
    [Number(assessmentId), tenantId]
  );
  if (aRows.length === 0) throw createHttpError('TPRM assessment not found', 404);
  const assessment = aRows[0];

  if (!canUserAccessAssessment(user, assessment)) {
    throw createHttpError('Forbidden: You are not assigned to this vendor assessment', 403);
  }
  if (['FINALIZED', 'APPROVED'].includes(assessment.status)) {
    throw createHttpError('Cannot remove evidence from a finalized assessment', 400);
  }

  const [rows] = await pool.query(
    `SELECT * FROM tprm_question_evidence WHERE id = ? AND assessment_id = ? AND tenant_id = ? AND deleted_at IS NULL`,
    [Number(evidenceId), assessment.id, tenantId]
  );
  if (rows.length === 0) throw createHttpError('Evidence attachment not found', 404);

  const evidence = rows[0];
  if (!isEvaluatorWriter(user) && Number(evidence.uploaded_by) !== Number(user.userId)) {
    throw createHttpError('Forbidden: You can only delete evidence you uploaded', 403);
  }

  await pool.query(`UPDATE tprm_question_evidence SET deleted_at = NOW() WHERE id = ? AND tenant_id = ?`, [evidence.id, tenantId]);
  removeStoredFile(evidence.storage_path);

  await recordAssessmentHistory(pool, {
    tenant_id: tenantId,
    assessment_id: assessment.id,
    question_id: evidence.question_id,
    action: 'EVIDENCE_DELETED',
    performed_by: user.userId,
    details: `Q${evidence.question_number}: Removed evidence "${evidence.original_file_name}"`,
  });

  await logSystemEvent(tenantId, user.userId, user.email, 'DELETE_TPRM_EVIDENCE', 'TPRM', 'TPRM_QUESTION_EVIDENCE', evidence.id, { fileName: evidence.original_file_name }, reqContext);
  return { deleted: true, id: evidence.id };
}

module.exports = {
  calculateTPRMScore,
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
  getQuestionEvidenceForDownload,
  deleteQuestionEvidence,
};
