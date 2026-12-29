const pool = require('../config/database');

/**
 * Service to handle Audit Management database operations
 */

const VALID_AUDIT_TYPES = ['INTERNAL', 'EXTERNAL', 'REGULATORY', 'CERTIFICATION'];
const VALID_AUDIT_STATUSES = [
  'PLANNED',
  'SCHEDULED',
  'IN_PROGRESS',
  'FIELDWORK_COMPLETE',
  'REPORTING',
  'CLOSED',
  'CANCELLED'
];

const OPTIONAL_DATE_FIELDS = [
  'planned_start_date',
  'planned_end_date',
  'actual_start_date',
  'actual_end_date'
];

function isValidCalendarDate(year, month, day) {
  const d = new Date(Date.UTC(year, month - 1, day));
  return (
    d.getUTCFullYear() === year &&
    d.getUTCMonth() === month - 1 &&
    d.getUTCDate() === day
  );
}

/**
 * Normalize an optional DATE input value.
 * - undefined stays undefined (so partial updates preserve existing DB values)
 * - null, empty string, or whitespace-only string becomes null
 * - valid YYYY-MM-DD / ISO date / Date object normalizes to 'YYYY-MM-DD'
 * - invalid non-empty values throw a 400 validation error
 */
function normalizeOptionalDate(value, fieldName = 'date') {
  if (value === undefined) return undefined;
  if (value === null) return null;

  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) {
      const err = new Error(`Invalid date value for ${fieldName}`);
      err.status = 400;
      throw err;
    }
    const y = value.getFullYear();
    const m = String(value.getMonth() + 1).padStart(2, '0');
    const d = String(value.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  if (typeof value !== 'string') {
    const err = new Error(`Invalid date format for ${fieldName}`);
    err.status = 400;
    throw err;
  }

  const trimmed = value.trim();
  if (trimmed === '') return null;

  const ymdMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (ymdMatch) {
    const year = Number(ymdMatch[1]);
    const month = Number(ymdMatch[2]);
    const day = Number(ymdMatch[3]);
    if (!isValidCalendarDate(year, month, day)) {
      const err = new Error(`Invalid calendar date for ${fieldName}: ${trimmed}`);
      err.status = 400;
      throw err;
    }
    return trimmed;
  }

  const isoMatch = /^(\d{4})-(\d{2})-(\d{2})T/.exec(trimmed);
  if (isoMatch) {
    const parsed = new Date(trimmed);
    if (!Number.isNaN(parsed.getTime())) {
      const datePart = `${isoMatch[1]}-${isoMatch[2]}-${isoMatch[3]}`;
      const year = Number(isoMatch[1]);
      const month = Number(isoMatch[2]);
      const day = Number(isoMatch[3]);
      if (isValidCalendarDate(year, month, day)) {
        return datePart;
      }
    }
  }

  const err = new Error(`Invalid date format for ${fieldName}. Expected YYYY-MM-DD`);
  err.status = 400;
  throw err;
}

/**
 * Normalize an optional nullable text field (description, scope, objectives).
 * - undefined stays undefined
 * - null, empty string, or whitespace-only string becomes null
 * - non-empty string is trimmed
 */
function normalizeOptionalText(value) {
  if (value === undefined) return undefined;
  if (value === null) return null;
  const trimmed = String(value).trim();
  return trimmed === '' ? null : trimmed;
}

/**
 * Format DB DATE columns on read as 'YYYY-MM-DD' or null to prevent timezone shifts
 * and handle legacy zero-dates safely.
 */
function formatDateColumn(value) {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return null;
    const y = value.getFullYear();
    const m = String(value.getMonth() + 1).padStart(2, '0');
    const d = String(value.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  const str = String(value).trim();
  if (!str || str.startsWith('0000-00-00')) return null;
  return str.slice(0, 10);
}

function formatAuditRow(row) {
  if (!row) return null;
  const formatted = { ...row };
  for (const field of OPTIONAL_DATE_FIELDS) {
    formatted[field] = formatDateColumn(row[field]);
  }
  return formatted;
}

/**
 * Check if a tenant exists and is active
 */
async function checkTenantExists(tenant_id) {
  const query = `SELECT id FROM tenants WHERE id = ? AND deleted_at IS NULL`;
  const [rows] = await pool.query(query, [tenant_id]);
  return rows.length > 0;
}

/**
 * Check if a user exists and belongs to the specified tenant
 */
async function checkUserInTenant(user_id, tenant_id) {
  const query = `SELECT id FROM users WHERE id = ? AND tenant_id = ? AND deleted_at IS NULL`;
  const [rows] = await pool.query(query, [user_id, tenant_id]);
  return rows.length > 0;
}

/**
 * Create a new audit engagement record
 */
async function createAudit({
  tenant_id,
  audit_code,
  title,
  description = null,
  audit_type = 'INTERNAL',
  lead_auditor_id,
  status = 'PLANNED',
  planned_start_date = null,
  planned_end_date = null,
  actual_start_date = null,
  actual_end_date = null,
  scope = null,
  objectives = null
}) {
  const normalizedCode = String(audit_code || '').trim();
  const normalizedTitle = String(title || '').trim();
  if (!normalizedCode || !normalizedTitle) {
    const err = new Error('audit_code and title cannot be empty');
    err.status = 400;
    throw err;
  }

  const normalizedDescription = description !== undefined ? normalizeOptionalText(description) : null;
  const normalizedScope = scope !== undefined ? normalizeOptionalText(scope) : null;
  const normalizedObjectives = objectives !== undefined ? normalizeOptionalText(objectives) : null;

  const normalizedPlannedStartDate = planned_start_date !== undefined
    ? normalizeOptionalDate(planned_start_date, 'planned_start_date')
    : null;
  const normalizedPlannedEndDate = planned_end_date !== undefined
    ? normalizeOptionalDate(planned_end_date, 'planned_end_date')
    : null;
  const normalizedActualStartDate = actual_start_date !== undefined
    ? normalizeOptionalDate(actual_start_date, 'actual_start_date')
    : null;
  const normalizedActualEndDate = actual_end_date !== undefined
    ? normalizeOptionalDate(actual_end_date, 'actual_end_date')
    : null;

  const query = `
    INSERT INTO audits (
      tenant_id,
      audit_code,
      title,
      description,
      audit_type,
      lead_auditor_id,
      status,
      planned_start_date,
      planned_end_date,
      actual_start_date,
      actual_end_date,
      scope,
      objectives
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `;

  const [result] = await pool.query(query, [
    tenant_id,
    normalizedCode,
    normalizedTitle,
    normalizedDescription,
    audit_type,
    lead_auditor_id,
    status,
    normalizedPlannedStartDate,
    normalizedPlannedEndDate,
    normalizedActualStartDate,
    normalizedActualEndDate,
    normalizedScope,
    normalizedObjectives
  ]);

  return getAuditById(result.insertId, tenant_id);
}

/**
 * Get audits for a tenant with optional status and audit_type filtering
 */
async function getAuditsByTenant(tenant_id, { status = null, audit_type = null } = {}) {
  let query = `
    SELECT 
      a.id,
      a.tenant_id,
      a.audit_code,
      a.title,
      a.description,
      a.audit_type,
      a.lead_auditor_id,
      CONCAT(u.first_name, ' ', u.last_name) AS lead_auditor_name,
      u.email AS lead_auditor_email,
      a.status,
      a.planned_start_date,
      a.planned_end_date,
      a.actual_start_date,
      a.actual_end_date,
      a.scope,
      a.objectives,
      a.created_at,
      a.updated_at
    FROM audits a
    LEFT JOIN users u ON a.lead_auditor_id = u.id
    WHERE a.tenant_id = ? AND a.deleted_at IS NULL
  `;

  const params = [tenant_id];

  if (status) {
    query += ` AND a.status = ?`;
    params.push(status);
  }

  if (audit_type) {
    query += ` AND a.audit_type = ?`;
    params.push(audit_type);
  }

  query += ` ORDER BY a.id DESC`;

  const [rows] = await pool.query(query, params);
  return rows.map(formatAuditRow);
}

/**
 * Get a single audit by ID and tenant ID
 */
async function getAuditById(id, tenant_id = null) {
  let query = `
    SELECT 
      a.id,
      a.tenant_id,
      a.audit_code,
      a.title,
      a.description,
      a.audit_type,
      a.lead_auditor_id,
      CONCAT(u.first_name, ' ', u.last_name) AS lead_auditor_name,
      u.email AS lead_auditor_email,
      a.status,
      a.planned_start_date,
      a.planned_end_date,
      a.actual_start_date,
      a.actual_end_date,
      a.scope,
      a.objectives,
      a.created_at,
      a.updated_at
    FROM audits a
    LEFT JOIN users u ON a.lead_auditor_id = u.id
    WHERE a.id = ? AND a.deleted_at IS NULL
  `;
  const params = [id];

  if (tenant_id) {
    query += ` AND a.tenant_id = ?`;
    params.push(tenant_id);
  }

  const [rows] = await pool.query(query, params);
  return rows.length ? formatAuditRow(rows[0]) : null;
}

/**
 * Update an existing audit record
 */
async function updateAudit(id, updateData, tenant_id) {
  const existing = await getAuditById(id, tenant_id);
  if (!existing) {
    return null;
  }

  let updatedTitle = existing.title;
  if (updateData.title !== undefined) {
    const trimmedTitle = String(updateData.title || '').trim();
    if (!trimmedTitle) {
      const err = new Error('Title cannot be empty');
      err.status = 400;
      throw err;
    }
    updatedTitle = trimmedTitle;
  }

  const resolveText = (field) =>
    updateData[field] !== undefined
      ? normalizeOptionalText(updateData[field])
      : existing[field];

  const resolveDate = (field) =>
    updateData[field] !== undefined
      ? normalizeOptionalDate(updateData[field], field)
      : formatDateColumn(existing[field]);

  const updatedDescription = resolveText('description');
  const updatedAuditType = updateData.audit_type !== undefined ? updateData.audit_type : existing.audit_type;
  const updatedLeadAuditorId = updateData.lead_auditor_id !== undefined ? updateData.lead_auditor_id : existing.lead_auditor_id;
  const updatedStatus = updateData.status !== undefined ? updateData.status : existing.status;
  const updatedPlannedStartDate = resolveDate('planned_start_date');
  const updatedPlannedEndDate = resolveDate('planned_end_date');
  const updatedActualStartDate = resolveDate('actual_start_date');
  const updatedActualEndDate = resolveDate('actual_end_date');
  const updatedScope = resolveText('scope');
  const updatedObjectives = resolveText('objectives');

  const query = `
    UPDATE audits
    SET 
      title = ?,
      description = ?,
      audit_type = ?,
      lead_auditor_id = ?,
      status = ?,
      planned_start_date = ?,
      planned_end_date = ?,
      actual_start_date = ?,
      actual_end_date = ?,
      scope = ?,
      objectives = ?
    WHERE id = ? AND tenant_id = ? AND deleted_at IS NULL
  `;

  await pool.query(query, [
    updatedTitle,
    updatedDescription,
    updatedAuditType,
    updatedLeadAuditorId,
    updatedStatus,
    updatedPlannedStartDate,
    updatedPlannedEndDate,
    updatedActualStartDate,
    updatedActualEndDate,
    updatedScope,
    updatedObjectives,
    id,
    tenant_id
  ]);

  return getAuditById(id, tenant_id);
}

/**
 * Soft delete an audit record
 */
async function deleteAudit(id, tenant_id) {
  const query = `
    UPDATE audits
    SET deleted_at = CURRENT_TIMESTAMP
    WHERE id = ? AND tenant_id = ? AND deleted_at IS NULL
  `;
  const [result] = await pool.query(query, [id, tenant_id]);
  return result.affectedRows > 0;
}

module.exports = {
  VALID_AUDIT_TYPES,
  VALID_AUDIT_STATUSES,
  normalizeOptionalDate,
  normalizeOptionalText,
  checkTenantExists,
  checkUserInTenant,
  createAudit,
  getAuditsByTenant,
  getAuditById,
  updateAudit,
  deleteAudit
};
