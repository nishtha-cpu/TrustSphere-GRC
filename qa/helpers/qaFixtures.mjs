import { createRequire } from 'node:module';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '../..');
const backendDir = path.join(repoRoot, 'backend');

const require = createRequire(import.meta.url);
require(path.join(backendDir, 'node_modules/dotenv')).config({
  path: path.join(backendDir, '.env'),
});
const bcrypt = require(path.join(backendDir, 'node_modules/bcryptjs'));
const pool = require(path.join(backendDir, 'config/database'));

export async function createQaFixtures(tag = `${Date.now()}`) {
  const uniq = `${tag}_${crypto.randomBytes(3).toString('hex')}`;
  const password = process.env.QA_TEST_PASSWORD || `Qa_${crypto.randomBytes(8).toString('hex')}!9`;
  const passwordHash = await bcrypt.hash(password, 8);

  const [tARes] = await pool.query(
    `INSERT INTO tenants (name, slug, status) VALUES (?, ?, 'ACTIVE')`,
    [`QA Tenant A ${uniq}`, `qa-a-${uniq}`]
  );
  const tenantAId = tARes.insertId;

  const [tBRes] = await pool.query(
    `INSERT INTO tenants (name, slug, status) VALUES (?, ?, 'ACTIVE')`,
    [`QA Tenant B ${uniq}`, `qa-b-${uniq}`]
  );
  const tenantBId = tBRes.insertId;

  const [tSuspRes] = await pool.query(
    `INSERT INTO tenants (name, slug, status) VALUES (?, ?, 'SUSPENDED')`,
    [`QA Suspended Tenant ${uniq}`, `qa-susp-${uniq}`]
  );
  const tenantSuspendedId = tSuspRes.insertId;

  // Create roles in Tenant A & B
  const roleCodes = ['SYSTEM_ADMIN', 'TENANT_ADMIN', 'POLICY_MGR', 'RISK_MANAGER', 'RISK_MGR', 'AUDITOR', 'SEC_OFFICER'];
  const rolesA = {};
  for (const code of roleCodes) {
    const [rRes] = await pool.query(
      `INSERT INTO roles (tenant_id, code, name, description) VALUES (?, ?, ?, ?)`,
      [tenantAId, code, `QA ${code}`, `QA Role ${code}`]
    );
    rolesA[code] = rRes.insertId;
  }

  const rolesB = {};
  for (const code of ['SYSTEM_ADMIN', 'TENANT_ADMIN', 'POLICY_MGR', 'RISK_MANAGER', 'AUDITOR', 'SEC_OFFICER']) {
    const [rRes] = await pool.query(
      `INSERT INTO roles (tenant_id, code, name, description) VALUES (?, ?, ?, ?)`,
      [tenantBId, code, `QA B ${code}`, `QA B Role ${code}`]
    );
    rolesB[code] = rRes.insertId;
  }

  async function createUser(tenantId, email, firstName, lastName, status = 'ACTIVE', roleId = null) {
    const [uRes] = await pool.query(
      `INSERT INTO users (tenant_id, email, password_hash, first_name, last_name, status)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [tenantId, email, passwordHash, firstName, lastName, status]
    );
    const userId = uRes.insertId;
    if (roleId) {
      await pool.query(`INSERT INTO user_roles (user_id, role_id) VALUES (?, ?)`, [userId, roleId]);
    }
    return { id: userId, tenantId, email, firstName, lastName, status };
  }

  const usersA = {
    sysAdmin: await createUser(tenantAId, `qa.sysadmin.${tag}@qa.invalid`, 'QA', 'SysAdmin', 'ACTIVE', rolesA.SYSTEM_ADMIN),
    tenantAdmin: await createUser(tenantAId, `qa.tenantadmin.${tag}@qa.invalid`, 'QA', 'TenantAdmin', 'ACTIVE', rolesA.TENANT_ADMIN),
    policyMgr: await createUser(tenantAId, `qa.policymgr.${tag}@qa.invalid`, 'QA', 'PolicyMgr', 'ACTIVE', rolesA.POLICY_MGR),
    riskMgr: await createUser(tenantAId, `qa.riskmgr.${tag}@qa.invalid`, 'QA', 'RiskMgr', 'ACTIVE', rolesA.RISK_MANAGER),
    riskMgrAlias: await createUser(tenantAId, `qa.riskmgralias.${tag}@qa.invalid`, 'QA', 'RiskMgrAlias', 'ACTIVE', rolesA.RISK_MGR),
    auditor: await createUser(tenantAId, `qa.auditor.${tag}@qa.invalid`, 'QA', 'Auditor', 'ACTIVE', rolesA.AUDITOR),
    secOfficer: await createUser(tenantAId, `qa.secofficer.${tag}@qa.invalid`, 'QA', 'SecOfficer', 'ACTIVE', rolesA.SEC_OFFICER),
    standardUser: await createUser(tenantAId, `qa.user.${tag}@qa.invalid`, 'QA', 'StandardUser', 'ACTIVE', null),
    inactiveUser: await createUser(tenantAId, `qa.inactive.${tag}@qa.invalid`, 'QA', 'InactiveUser', 'INACTIVE', rolesA.RISK_MANAGER),
  };

  const usersB = {
    sysAdmin: await createUser(tenantBId, `qa.b.sysadmin.${tag}@qa.invalid`, 'QA B', 'SysAdmin', 'ACTIVE', rolesB.SYSTEM_ADMIN),
    tenantAdmin: await createUser(tenantBId, `qa.b.tenantadmin.${tag}@qa.invalid`, 'QA B', 'TenantAdmin', 'ACTIVE', rolesB.TENANT_ADMIN),
    auditor: await createUser(tenantBId, `qa.b.auditor.${tag}@qa.invalid`, 'QA B', 'Auditor', 'ACTIVE', rolesB.AUDITOR),
  };

  const suspendedUser = await createUser(
    tenantSuspendedId,
    `qa.suspended.${tag}@qa.invalid`,
    'QA',
    'SuspendedTenant',
    'ACTIVE',
    null
  );

  // Create Risk Categories for Tenant A and Tenant B
  const [catARes] = await pool.query(
    `INSERT INTO risk_categories (tenant_id, name, description) VALUES (?, 'Privacy & Security', 'QA Category A')`,
    [tenantAId]
  );
  const [catBRes] = await pool.query(
    `INSERT INTO risk_categories (tenant_id, name, description) VALUES (?, 'Compliance', 'QA Category B')`,
    [tenantBId]
  );

  return {
    tag,
    password,
    tenantAId,
    tenantBId,
    tenantSuspendedId,
    rolesA,
    rolesB,
    usersA,
    usersB,
    suspendedUser,
    categoryAId: catARes.insertId,
    categoryBId: catBRes.insertId,
    pool,
  };
}

export async function cleanupQaFixtures(fixtures) {
  if (!fixtures) return;
  const tenantIds = [fixtures.tenantAId, fixtures.tenantBId, fixtures.tenantSuspendedId].filter(Boolean);
  if (tenantIds.length === 0) return;

  const placeholders = tenantIds.map(() => '?').join(', ');
  const queries = [
    `DELETE FROM system_audit_logs WHERE tenant_id IN (${placeholders})`,
    `DELETE FROM user_notifications WHERE tenant_id IN (${placeholders})`,
    `DELETE FROM compliance_evidence_history WHERE tenant_id IN (${placeholders})`,
    `DELETE FROM control_evidence_mappings WHERE tenant_id IN (${placeholders})`,
    `DELETE FROM compliance_tasks WHERE tenant_id IN (${placeholders})`,
    `DELETE FROM compliance_evidence WHERE tenant_id IN (${placeholders})`,
    `DELETE FROM compliance_controls WHERE tenant_id IN (${placeholders})`,
    `DELETE FROM cookie_consents WHERE tenant_id IN (${placeholders})`,
    `DELETE FROM cookie_inventory WHERE tenant_id IN (${placeholders})`,
    `DELETE FROM tprm_assessment_history WHERE tenant_id IN (${placeholders})`,
    `DELETE FROM tprm_question_evidence WHERE tenant_id IN (${placeholders})`,
    `DELETE FROM tprm_assessment_responses WHERE tenant_id IN (${placeholders})`,
    `DELETE FROM tprm_findings WHERE tenant_id IN (${placeholders})`,
    `DELETE FROM tprm_assessments WHERE tenant_id IN (${placeholders})`,
    `DELETE FROM tprm_questionnaire_versions WHERE tenant_id IN (${placeholders})`,
    `DELETE FROM vendors WHERE tenant_id IN (${placeholders})`,
    `DELETE FROM incident_history WHERE tenant_id IN (${placeholders})`,
    `DELETE FROM privacy_incidents WHERE tenant_id IN (${placeholders})`,
    `DELETE FROM data_flows WHERE tenant_id IN (${placeholders})`,
    `DELETE FROM data_assets WHERE tenant_id IN (${placeholders})`,
    `DELETE FROM ropa_history WHERE tenant_id IN (${placeholders})`,
    `DELETE FROM ropa_records WHERE tenant_id IN (${placeholders})`,
    `DELETE FROM dpia_remediations WHERE tenant_id IN (${placeholders})`,
    `DELETE FROM dpia_history WHERE tenant_id IN (${placeholders})`,
    `DELETE FROM dpia_assessments WHERE tenant_id IN (${placeholders})`,
    `DELETE FROM dsr_history WHERE tenant_id IN (${placeholders})`,
    `DELETE FROM data_subject_requests WHERE tenant_id IN (${placeholders})`,
    `DELETE FROM consent_history WHERE tenant_id IN (${placeholders})`,
    `DELETE FROM consent_records WHERE tenant_id IN (${placeholders})`,
    `DELETE FROM consent_purposes WHERE tenant_id IN (${placeholders})`,
    `UPDATE policies SET current_version_id = NULL WHERE tenant_id IN (${placeholders})`,
    `DELETE FROM policy_audit_history WHERE tenant_id IN (${placeholders})`,
    `DELETE FROM policy_documents WHERE tenant_id IN (${placeholders})`,
    `DELETE FROM policy_versions WHERE tenant_id IN (${placeholders})`,
    `DELETE FROM policies WHERE tenant_id IN (${placeholders})`,
    `DELETE FROM audit_evidence WHERE tenant_id IN (${placeholders})`,
    `DELETE FROM corrective_actions WHERE tenant_id IN (${placeholders})`,
    `DELETE FROM audit_findings WHERE tenant_id IN (${placeholders})`,
    `DELETE FROM audit_auditors WHERE audit_id IN (SELECT id FROM audits WHERE tenant_id IN (${placeholders}))`,
    `DELETE FROM audits WHERE tenant_id IN (${placeholders})`,
    `DELETE FROM risk_assessments WHERE tenant_id IN (${placeholders})`,
    `DELETE FROM risks WHERE tenant_id IN (${placeholders})`,
    `DELETE FROM risk_categories WHERE tenant_id IN (${placeholders})`,
    `DELETE FROM user_roles WHERE user_id IN (SELECT id FROM users WHERE tenant_id IN (${placeholders}))`,
    `DELETE FROM users WHERE tenant_id IN (${placeholders})`,
    `DELETE FROM roles WHERE tenant_id IN (${placeholders})`,
    `DELETE FROM tenants WHERE id IN (${placeholders})`,
  ];

  for (const sql of queries) {
    await pool.query(sql, tenantIds);
  }
}

export async function closeDbPool() {
  await pool.end();
}
