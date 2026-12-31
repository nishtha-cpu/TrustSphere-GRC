const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '../.env') });
const pool = require('../config/database');

async function columnExists(connection, tableName, columnName) {
  const [rows] = await connection.query(
    `SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ? LIMIT 1`,
    [tableName, columnName]
  );
  return rows.length > 0;
}

async function addColumnIfMissing(connection, tableName, columnName, definitionSql) {
  const exists = await columnExists(connection, tableName, columnName);
  if (!exists) {
    await connection.query(`ALTER TABLE \`${tableName}\` ADD COLUMN \`${columnName}\` ${definitionSql}`);
  }
}

async function runMigration() {
  const connection = await pool.getConnection();
  try {
    // 1. Update policies.status enum & add workflow governance columns
    await connection.query(`
      ALTER TABLE policies
      MODIFY COLUMN status ENUM(
        'DRAFT',
        'SUBMITTED_FOR_REVIEW',
        'UNDER_REVIEW',
        'APPROVED',
        'REJECTED',
        'PUBLISHED',
        'ARCHIVED'
      ) NOT NULL DEFAULT 'DRAFT'
    `);

    const policyColumns = [
      ['submitted_by', 'BIGINT(20) UNSIGNED NULL'],
      ['submitted_at', 'DATETIME NULL'],
      ['reviewer_id', 'BIGINT(20) UNSIGNED NULL'],
      ['reviewed_at', 'DATETIME NULL'],
      ['review_comments', 'TEXT NULL'],
      ['approver_id', 'BIGINT(20) UNSIGNED NULL'],
      ['approved_at', 'DATETIME NULL'],
      ['approval_comments', 'TEXT NULL'],
      ['rejected_by', 'BIGINT(20) UNSIGNED NULL'],
      ['rejected_at', 'DATETIME NULL'],
      ['rejection_reason', 'TEXT NULL'],
      ['published_by', 'BIGINT(20) UNSIGNED NULL'],
      ['published_at', 'DATETIME NULL'],
    ];

    for (const [col, def] of policyColumns) {
      await addColumnIfMissing(connection, 'policies', col, def);
    }

    // 2. Enhance policy_versions with workflow status & review/approval/rejection notes
    const versionColumns = [
      [
        'status',
        "ENUM('DRAFT','SUBMITTED_FOR_REVIEW','UNDER_REVIEW','APPROVED','REJECTED','PUBLISHED') NOT NULL DEFAULT 'DRAFT'",
      ],
      ['submitted_by', 'BIGINT(20) UNSIGNED NULL'],
      ['submitted_at', 'DATETIME NULL'],
      ['reviewer_id', 'BIGINT(20) UNSIGNED NULL'],
      ['reviewed_at', 'DATETIME NULL'],
      ['review_comments', 'TEXT NULL'],
      ['approval_comments', 'TEXT NULL'],
      ['rejected_by', 'BIGINT(20) UNSIGNED NULL'],
      ['rejected_at', 'DATETIME NULL'],
      ['rejection_reason', 'TEXT NULL'],
    ];

    for (const [col, def] of versionColumns) {
      await addColumnIfMissing(connection, 'policy_versions', col, def);
    }

    // Backfill version status cleanly for existing rows still marked DRAFT
    await connection.query(`
      UPDATE policy_versions
      SET status = CASE
        WHEN published_at IS NOT NULL THEN 'PUBLISHED'
        WHEN approved_at IS NOT NULL OR approved_by IS NOT NULL THEN 'APPROVED'
        WHEN reviewed_by IS NOT NULL THEN 'UNDER_REVIEW'
        ELSE status
      END
      WHERE status = 'DRAFT'
    `);

    // 3. Policy Documents table (real binary document storage metadata)
    await connection.query(`
      CREATE TABLE IF NOT EXISTS policy_documents (
        id BIGINT(20) UNSIGNED NOT NULL AUTO_INCREMENT,
        tenant_id BIGINT(20) UNSIGNED NOT NULL,
        policy_id BIGINT(20) UNSIGNED NOT NULL,
        version_id BIGINT(20) UNSIGNED NULL,
        original_file_name VARCHAR(255) NOT NULL,
        stored_file_name VARCHAR(255) NOT NULL,
        storage_path VARCHAR(500) NOT NULL,
        mime_type VARCHAR(120) NOT NULL,
        file_extension VARCHAR(20) NOT NULL,
        file_size_bytes BIGINT(20) UNSIGNED NOT NULL,
        checksum_sha256 VARCHAR(64) NULL,
        uploaded_by BIGINT(20) UNSIGNED NOT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        deleted_at DATETIME NULL,
        PRIMARY KEY (id),
        KEY idx_poldoc_tenant_policy (tenant_id, policy_id),
        KEY idx_poldoc_version (version_id),
        CONSTRAINT fk_poldoc_tenant FOREIGN KEY (tenant_id) REFERENCES tenants (id) ON DELETE CASCADE ON UPDATE CASCADE,
        CONSTRAINT fk_poldoc_policy FOREIGN KEY (policy_id) REFERENCES policies (id) ON DELETE CASCADE ON UPDATE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    // 4. Policy Audit History table
    await connection.query(`
      CREATE TABLE IF NOT EXISTS policy_audit_history (
        id BIGINT(20) UNSIGNED NOT NULL AUTO_INCREMENT,
        tenant_id BIGINT(20) UNSIGNED NOT NULL,
        policy_id BIGINT(20) UNSIGNED NOT NULL,
        version_id BIGINT(20) UNSIGNED NULL,
        action VARCHAR(80) NOT NULL,
        from_status VARCHAR(50) NULL,
        to_status VARCHAR(50) NULL,
        performed_by BIGINT(20) UNSIGNED NOT NULL,
        assigned_reviewer_id BIGINT(20) UNSIGNED NULL,
        assigned_approver_id BIGINT(20) UNSIGNED NULL,
        comments TEXT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (id),
        KEY idx_polhist_tenant_policy (tenant_id, policy_id),
        CONSTRAINT fk_polhist_tenant FOREIGN KEY (tenant_id) REFERENCES tenants (id) ON DELETE CASCADE ON UPDATE CASCADE,
        CONSTRAINT fk_polhist_policy FOREIGN KEY (policy_id) REFERENCES policies (id) ON DELETE CASCADE ON UPDATE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    // 5. Compliance Controls table
    await connection.query(`
      CREATE TABLE IF NOT EXISTS compliance_controls (
        id BIGINT(20) UNSIGNED NOT NULL AUTO_INCREMENT,
        tenant_id BIGINT(20) UNSIGNED NOT NULL,
        control_code VARCHAR(50) NOT NULL,
        title VARCHAR(255) NOT NULL,
        description TEXT NULL,
        framework ENUM('DPDP','GDPR','ISO_27001','SOC_2','INTERNAL') NOT NULL DEFAULT 'DPDP',
        category VARCHAR(100) NOT NULL DEFAULT 'Privacy Governance',
        owner_id BIGINT(20) UNSIGNED NULL,
        status ENUM('COMPLIANT','AT_RISK','NON_COMPLIANT','NOT_TESTED') NOT NULL DEFAULT 'NOT_TESTED',
        automation_rule VARCHAR(100) NOT NULL DEFAULT 'MANUAL',
        last_evaluated_at DATETIME NULL,
        last_evaluation_details TEXT NULL,
        review_frequency_days INT UNSIGNED NOT NULL DEFAULT 90,
        next_review_date DATE NULL,
        created_by BIGINT(20) UNSIGNED NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        deleted_at DATETIME NULL,
        PRIMARY KEY (id),
        UNIQUE KEY uk_cc_tenant_code (tenant_id, control_code),
        KEY idx_cc_tenant_status (tenant_id, status),
        CONSTRAINT fk_cc_tenant FOREIGN KEY (tenant_id) REFERENCES tenants (id) ON DELETE CASCADE ON UPDATE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    // 6. Compliance Evidence Vault table
    await connection.query(`
      CREATE TABLE IF NOT EXISTS compliance_evidence (
        id BIGINT(20) UNSIGNED NOT NULL AUTO_INCREMENT,
        tenant_id BIGINT(20) UNSIGNED NOT NULL,
        audit_id BIGINT(20) UNSIGNED NULL,
        policy_id BIGINT(20) UNSIGNED NULL,
        title VARCHAR(255) NOT NULL,
        description TEXT NULL,
        source_type ENUM('FILE_UPLOAD','POLICY_LINK','AUDIT_LINK','SYSTEM_CHECK') NOT NULL DEFAULT 'FILE_UPLOAD',
        file_name VARCHAR(255) NULL,
        storage_key VARCHAR(500) NULL,
        file_size_bytes BIGINT(20) UNSIGNED NULL,
        mime_type VARCHAR(120) NULL,
        checksum_sha256 VARCHAR(64) NULL,
        collected_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        expires_at DATE NULL,
        freshness_days INT UNSIGNED NOT NULL DEFAULT 90,
        status ENUM('VALID','EXPIRING_SOON','EXPIRED','REVOKED') NOT NULL DEFAULT 'VALID',
        uploaded_by BIGINT(20) UNSIGNED NOT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        deleted_at DATETIME NULL,
        PRIMARY KEY (id),
        KEY idx_ce_tenant_status (tenant_id, status),
        CONSTRAINT fk_ce_tenant FOREIGN KEY (tenant_id) REFERENCES tenants (id) ON DELETE CASCADE ON UPDATE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    // 7. Control <-> Evidence Mapping table
    await connection.query(`
      CREATE TABLE IF NOT EXISTS control_evidence_mappings (
        id BIGINT(20) UNSIGNED NOT NULL AUTO_INCREMENT,
        tenant_id BIGINT(20) UNSIGNED NOT NULL,
        control_id BIGINT(20) UNSIGNED NOT NULL,
        evidence_id BIGINT(20) UNSIGNED NOT NULL,
        mapped_by BIGINT(20) UNSIGNED NOT NULL,
        notes TEXT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (id),
        UNIQUE KEY uk_cem_mapping (tenant_id, control_id, evidence_id),
        KEY idx_cem_control (control_id),
        KEY idx_cem_evidence (evidence_id),
        CONSTRAINT fk_cem_tenant FOREIGN KEY (tenant_id) REFERENCES tenants (id) ON DELETE CASCADE ON UPDATE CASCADE,
        CONSTRAINT fk_cem_control FOREIGN KEY (control_id) REFERENCES compliance_controls (id) ON DELETE CASCADE ON UPDATE CASCADE,
        CONSTRAINT fk_cem_evidence FOREIGN KEY (evidence_id) REFERENCES compliance_evidence (id) ON DELETE CASCADE ON UPDATE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    // 8. Compliance Tasks table
    await connection.query(`
      CREATE TABLE IF NOT EXISTS compliance_tasks (
        id BIGINT(20) UNSIGNED NOT NULL AUTO_INCREMENT,
        tenant_id BIGINT(20) UNSIGNED NOT NULL,
        control_id BIGINT(20) UNSIGNED NULL,
        title VARCHAR(255) NOT NULL,
        description TEXT NULL,
        assigned_to BIGINT(20) UNSIGNED NULL,
        assigned_by BIGINT(20) UNSIGNED NOT NULL,
        priority ENUM('LOW','MEDIUM','HIGH','CRITICAL') NOT NULL DEFAULT 'MEDIUM',
        status ENUM('OPEN','IN_PROGRESS','COMPLETED','OVERDUE') NOT NULL DEFAULT 'OPEN',
        due_date DATE NULL,
        completed_at DATETIME NULL,
        resolution_notes TEXT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        deleted_at DATETIME NULL,
        PRIMARY KEY (id),
        KEY idx_ct_tenant_status (tenant_id, status),
        CONSTRAINT fk_ct_tenant FOREIGN KEY (tenant_id) REFERENCES tenants (id) ON DELETE CASCADE ON UPDATE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    // 9. Compliance Evidence & Control Immutable History table
    await connection.query(`
      CREATE TABLE IF NOT EXISTS compliance_evidence_history (
        id BIGINT(20) UNSIGNED NOT NULL AUTO_INCREMENT,
        tenant_id BIGINT(20) UNSIGNED NOT NULL,
        entity_type ENUM('CONTROL','EVIDENCE','TASK') NOT NULL,
        entity_id BIGINT(20) UNSIGNED NOT NULL,
        action VARCHAR(80) NOT NULL,
        previous_status VARCHAR(50) NULL,
        new_status VARCHAR(50) NULL,
        performed_by BIGINT(20) UNSIGNED NOT NULL,
        notes TEXT NULL,
        performed_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (id),
        KEY idx_ceh_tenant_entity (tenant_id, entity_type, entity_id),
        CONSTRAINT fk_ceh_tenant FOREIGN KEY (tenant_id) REFERENCES tenants (id) ON DELETE CASCADE ON UPDATE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    // 10. Real User Workflow Notifications table
    await connection.query(`
      CREATE TABLE IF NOT EXISTS user_notifications (
        id BIGINT(20) UNSIGNED NOT NULL AUTO_INCREMENT,
        tenant_id BIGINT(20) UNSIGNED NOT NULL,
        user_id BIGINT(20) UNSIGNED NOT NULL,
        title VARCHAR(255) NOT NULL,
        message TEXT NOT NULL,
        module VARCHAR(60) NOT NULL DEFAULT 'COMPLIANCE',
        entity_type VARCHAR(60) NULL,
        entity_id BIGINT(20) UNSIGNED NULL,
        is_read TINYINT(1) NOT NULL DEFAULT 0,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (id),
        KEY idx_un_tenant_user (tenant_id, user_id, is_read),
        CONSTRAINT fk_un_tenant FOREIGN KEY (tenant_id) REFERENCES tenants (id) ON DELETE CASCADE ON UPDATE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    console.log('Migration migrate_compliance_automation_policy_workflow completed successfully.');
  } finally {
    connection.release();
  }
}

if (require.main === module) {
  runMigration()
    .then(async () => {
      await pool.end();
      process.exit(0);
    })
    .catch(async (err) => {
      console.error('Migration failed:', err);
      await pool.end();
      process.exit(1);
    });
}

module.exports = { runMigration };
