const path = require('path');
const fs = require('fs');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
const pool = require('../config/database');

const BANK_PATH = path.join(__dirname, '..', 'data', 'prayogbharti_tprm_v2_bank.json');

const OFFICIAL_INSTRUCTIONS = [
  "1. Please respond to each question in the 'Questionnaire' sheet. Select a Status from the drop-down and describe your response.",
  '2. Where details or descriptions are requested, please describe them in detail.',
  "3. Please share supporting evidence / documents wherever indicated in the 'Evidence Expected' column.",
  '4. Yellow cells are to be filled by the vendor. Grey cells are for PrayogBharti use only.',
  '5. For any clarification, please reach out to the PrayogBharti SPOC listed above.',
  '6. The information shared will be kept confidential and will not be shared with any unauthorised third party.',
  "7. 'Risk Rating' and 'Conclusion' will be completed by the PrayogBharti GRC / InfoSec team based on your response and evidence.",
];

async function columnExists(connection, table, col) {
  const [rows] = await connection.query(`SHOW COLUMNS FROM \`${table}\` LIKE ?`, [col]);
  return rows.length > 0;
}

async function addColumnIfMissing(connection, table, col, definition) {
  const exists = await columnExists(connection, table, col);
  if (!exists) {
    await connection.query(`ALTER TABLE \`${table}\` ADD COLUMN \`${col}\` ${definition}`);
  }
}

async function seedOfficialQuestionnaireV2(connection) {
  if (!fs.existsSync(BANK_PATH)) {
    throw new Error(`Official question bank JSON missing at ${BANK_PATH}`);
  }
  const bank = JSON.parse(fs.readFileSync(BANK_PATH, 'utf8'));
  const docControl = bank.document_control || {};

  const [existingRows] = await connection.query(
    `SELECT id FROM tprm_questionnaire_versions WHERE scope_key = 'GLOBAL' AND template_code = ? AND version_label = ? LIMIT 1`,
    [bank.template_code, bank.version]
  );

  let versionId;
  if (existingRows.length > 0) {
    versionId = existingRows[0].id;
    const [qCountRows] = await connection.query(
      `SELECT COUNT(*) AS cnt FROM tprm_questionnaire_questions WHERE version_id = ?`,
      [versionId]
    );
    if (Number(qCountRows[0]?.cnt || 0) === bank.questions.length) {
      return { versionId, seeded: false, totalQuestions: bank.questions.length };
    }
    // Repair incomplete seed cleanly
    await connection.query(`DELETE FROM tprm_questionnaire_questions WHERE version_id = ?`, [versionId]);
    await connection.query(`DELETE FROM tprm_questionnaire_sections WHERE version_id = ?`, [versionId]);
  } else {
    const [vRes] = await connection.query(
      `INSERT INTO tprm_questionnaire_versions
        (tenant_id, scope_key, template_code, version_label, title, organisation, classification, owner_name, approved_by, distribution, document_control_json, instructions_json, is_official, is_locked, status)
       VALUES (NULL, 'GLOBAL', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 1, 'ACTIVE')`,
      [
        bank.template_code,
        bank.version,
        docControl['Document Name'] || bank.title,
        docControl['Organisation'] || bank.organisation,
        docControl['Classification'] || 'Confidential',
        docControl['Owner'] || 'GRC / Information Security Team – PrayogBharti Foundation',
        docControl['Approved by'] || 'CISO / Head of Information Security',
        docControl['Distribution'] || 'GRC, InfoSec, Procurement & Legal Teams',
        JSON.stringify({ document_control: docControl, document_history: bank.document_history || [] }),
        JSON.stringify(OFFICIAL_INSTRUCTIONS),
      ]
    );
    versionId = vRes.insertId;
  }

  const sectionIdByOrder = new Map();
  for (const sec of bank.sections) {
    const [sRes] = await connection.query(
      `INSERT INTO tprm_questionnaire_sections (version_id, section_order, title)
       VALUES (?, ?, ?)`,
      [versionId, sec.section_order, sec.title]
    );
    sectionIdByOrder.set(sec.section_order, sRes.insertId);
  }

  for (const q of bank.questions) {
    const sectionId = sectionIdByOrder.get(q.section_order);
    await connection.query(
      `INSERT INTO tprm_questionnaire_questions
        (version_id, section_id, question_number, section_title, question_text, evidence_expected, status_options_json, risk_rating_options_json, is_required, excel_row)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        versionId,
        sectionId,
        q.question_number,
        q.section_title,
        q.question_text,
        q.evidence_expected || null,
        JSON.stringify(q.status_options || ['Yes', 'No', 'Partial', 'Not Applicable']),
        JSON.stringify(q.risk_rating_options || ['High', 'Medium', 'Low', 'No Risk']),
        q.is_required ? 1 : 0,
        q.excel_row || null,
      ]
    );
  }

  return { versionId, seeded: true, totalQuestions: bank.questions.length };
}

async function runMigration() {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();

    await connection.query(`
      CREATE TABLE IF NOT EXISTS tprm_questionnaire_versions (
        id INT AUTO_INCREMENT PRIMARY KEY,
        tenant_id INT NULL,
        scope_key VARCHAR(32) NOT NULL DEFAULT 'GLOBAL',
        template_code VARCHAR(64) NOT NULL,
        version_label VARCHAR(32) NOT NULL,
        title VARCHAR(255) NOT NULL,
        organisation VARCHAR(255) NULL,
        classification VARCHAR(64) NULL,
        owner_name VARCHAR(255) NULL,
        approved_by VARCHAR(255) NULL,
        distribution VARCHAR(255) NULL,
        document_control_json LONGTEXT NULL,
        instructions_json LONGTEXT NULL,
        is_official TINYINT(1) NOT NULL DEFAULT 0,
        is_locked TINYINT(1) NOT NULL DEFAULT 0,
        status ENUM('ACTIVE', 'DRAFT', 'ARCHIVED') NOT NULL DEFAULT 'ACTIVE',
        created_by INT NULL,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        UNIQUE KEY uq_tprm_qv_scope_code_ver (scope_key, template_code, version_label),
        INDEX idx_tprm_qv_tenant (tenant_id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    await connection.query(`
      CREATE TABLE IF NOT EXISTS tprm_questionnaire_sections (
        id INT AUTO_INCREMENT PRIMARY KEY,
        version_id INT NOT NULL,
        section_order INT NOT NULL,
        title VARCHAR(255) NOT NULL,
        description TEXT NULL,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (version_id) REFERENCES tprm_questionnaire_versions(id) ON DELETE CASCADE,
        UNIQUE KEY uq_tprm_qs_ver_order (version_id, section_order)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    await connection.query(`
      CREATE TABLE IF NOT EXISTS tprm_questionnaire_questions (
        id INT AUTO_INCREMENT PRIMARY KEY,
        version_id INT NOT NULL,
        section_id INT NOT NULL,
        question_number INT NOT NULL,
        section_title VARCHAR(255) NOT NULL,
        question_text TEXT NOT NULL,
        evidence_expected TEXT NULL,
        status_options_json TEXT NULL,
        risk_rating_options_json TEXT NULL,
        is_required TINYINT(1) NOT NULL DEFAULT 1,
        excel_row INT NULL,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (version_id) REFERENCES tprm_questionnaire_versions(id) ON DELETE CASCADE,
        FOREIGN KEY (section_id) REFERENCES tprm_questionnaire_sections(id) ON DELETE CASCADE,
        UNIQUE KEY uq_tprm_qq_ver_num (version_id, question_number)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    // Extend tprm_assessments while keeping all existing columns/values compatible
    await connection.query(`
      ALTER TABLE tprm_assessments
      MODIFY COLUMN status ENUM(
        'DRAFT',
        'SHARED_WITH_VENDOR',
        'IN_PROGRESS',
        'SUBMITTED',
        'IN_REVIEW',
        'APPROVED',
        'REJECTED',
        'FINALIZED'
      ) NOT NULL DEFAULT 'DRAFT'
    `);

    const assessCols = [
      ['assessment_mode', "ENUM('LEGACY_SCORE', 'QUESTIONNAIRE_V2') NOT NULL DEFAULT 'LEGACY_SCORE'"],
      ['questionnaire_version_id', 'INT NULL'],
      ['application_name', 'VARCHAR(255) NULL'],
      ['vendor_address', 'TEXT NULL'],
      ['scope_of_work', 'TEXT NULL'],
      ['contract_period', 'VARCHAR(150) NULL'],
      ['vendor_respondent_user_id', 'INT NULL'],
      ['vendor_respondent_name', 'VARCHAR(150) NULL'],
      ['vendor_respondent_email', 'VARCHAR(150) NULL'],
      ['evaluator_spoc_user_id', 'INT NULL'],
      ['evaluator_spoc_name', 'VARCHAR(150) NULL'],
      ['evaluator_spoc_department', 'VARCHAR(150) NULL'],
      ['evaluator_spoc_email', 'VARCHAR(150) NULL'],
      ['evaluation_date', 'DATE NULL'],
      ['data_sensitivity', "ENUM('HIGH_RISK', 'MEDIUM_RISK', 'LOW_RISK', 'NO_RISK') NULL"],
      ['overall_risk_outcome', "ENUM('High', 'Medium', 'Low', 'No Risk') NULL"],
      ['evaluator_conclusion', 'TEXT NULL'],
      ['shared_at', 'DATETIME NULL'],
      ['last_saved_at', 'DATETIME NULL'],
      ['submitted_at', 'DATETIME NULL'],
      ['finalized_by', 'INT NULL'],
      ['finalized_at', 'DATETIME NULL'],
      ['created_by', 'INT NULL'],
    ];

    for (const [col, def] of assessCols) {
      await addColumnIfMissing(connection, 'tprm_assessments', col, def);
    }

    await connection.query(`
      CREATE TABLE IF NOT EXISTS tprm_assessment_responses (
        id INT AUTO_INCREMENT PRIMARY KEY,
        tenant_id INT NOT NULL,
        assessment_id INT NOT NULL,
        question_id INT NOT NULL,
        question_number INT NOT NULL,
        vendor_status ENUM('Yes', 'No', 'Partial', 'Not Applicable') NULL,
        vendor_response TEXT NULL,
        vendor_updated_by INT NULL,
        vendor_updated_at DATETIME NULL,
        evaluator_risk_rating ENUM('High', 'Medium', 'Low', 'No Risk') NULL,
        evaluator_conclusion TEXT NULL,
        evaluator_updated_by INT NULL,
        evaluator_updated_at DATETIME NULL,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        FOREIGN KEY (assessment_id) REFERENCES tprm_assessments(id) ON DELETE CASCADE,
        FOREIGN KEY (question_id) REFERENCES tprm_questionnaire_questions(id) ON DELETE RESTRICT,
        UNIQUE KEY uq_tprm_ar_assess_q (assessment_id, question_id),
        INDEX idx_tprm_ar_tenant (tenant_id, assessment_id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    await connection.query(`
      CREATE TABLE IF NOT EXISTS tprm_question_evidence (
        id INT AUTO_INCREMENT PRIMARY KEY,
        tenant_id INT NOT NULL,
        assessment_id INT NOT NULL,
        question_id INT NOT NULL,
        question_number INT NOT NULL,
        original_file_name VARCHAR(255) NOT NULL,
        stored_file_name VARCHAR(255) NOT NULL,
        storage_path VARCHAR(500) NOT NULL,
        mime_type VARCHAR(128) NOT NULL,
        file_extension VARCHAR(20) NOT NULL,
        file_size_bytes BIGINT NOT NULL,
        checksum_sha256 CHAR(64) NOT NULL,
        uploaded_by INT NULL,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        deleted_at DATETIME NULL,
        FOREIGN KEY (assessment_id) REFERENCES tprm_assessments(id) ON DELETE CASCADE,
        FOREIGN KEY (question_id) REFERENCES tprm_questionnaire_questions(id) ON DELETE RESTRICT,
        INDEX idx_tprm_qe_tenant_assess (tenant_id, assessment_id, question_id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    await connection.query(`
      CREATE TABLE IF NOT EXISTS tprm_assessment_history (
        id INT AUTO_INCREMENT PRIMARY KEY,
        tenant_id INT NOT NULL,
        assessment_id INT NOT NULL,
        question_id INT NULL,
        action VARCHAR(64) NOT NULL,
        from_status VARCHAR(32) NULL,
        to_status VARCHAR(32) NULL,
        performed_by INT NULL,
        details TEXT NULL,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (assessment_id) REFERENCES tprm_assessments(id) ON DELETE CASCADE,
        INDEX idx_tprm_ah_tenant_assess (tenant_id, assessment_id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    const seedRes = await seedOfficialQuestionnaireV2(connection);
    await connection.commit();
    return seedRes;
  } catch (err) {
    await connection.rollback();
    throw err;
  } finally {
    connection.release();
  }
}

if (require.main === module) {
  runMigration()
    .then((res) => {
      console.log('TPRM Questionnaire V2.0 migration succeeded:', res);
      process.exit(0);
    })
    .catch((err) => {
      console.error('TPRM Questionnaire V2.0 migration failed:', err);
      process.exit(1);
    });
}

module.exports = { runMigration, seedOfficialQuestionnaireV2 };
