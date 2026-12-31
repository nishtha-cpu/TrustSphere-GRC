const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const express = require('express');
const jwt = require('jsonwebtoken');

const dbModulePath = require.resolve('../config/database');
const prevDbCache = require.cache[dbModulePath];

let mockScenario = 'EMPTY_TENANT';
let mockActiveRoles = ['SYSTEM_ADMIN'];
let consentListSqlSeen = '';
let consentDetailSqlSeen = '';

function installDbStub() {
  require.cache[dbModulePath] = {
    id: dbModulePath,
    filename: dbModulePath,
    loaded: true,
    exports: {
      query: async (sql, params = []) => {
        const q = sql.replace(/\s+/g, ' ').trim();

        if (q.includes('FROM user_roles ur JOIN roles r')) {
          return [mockActiveRoles.map((code) => ({ code }))];
        }

        if (q.includes('UPDATE consent_records SET status = \'EXPIRED\'')) {
          return [{ affectedRows: 0 }];
        }

        if (q.includes('FROM consent_records WHERE tenant_id = ?')) {
          if (mockScenario === 'EMPTY_TENANT') {
            return [[{ total_consents: 0, active_consents: 0, withdrawn_consents: 0, expired_consents: 0 }]];
          }
          return [[{ total_consents: 2, active_consents: 1, withdrawn_consents: 1, expired_consents: 0 }]];
        }

        if (q.includes('FROM data_subject_requests WHERE tenant_id = ?')) {
          if (mockScenario === 'EMPTY_TENANT') {
            return [[{ total_dsrs: 0, pending_dsrs: 0, completed_dsrs: 0 }]];
          }
          return [[{ total_dsrs: 2, pending_dsrs: 1, completed_dsrs: 1 }]];
        }

        if (q.includes('FROM dpia_assessments WHERE tenant_id = ?')) {
          if (mockScenario === 'EMPTY_TENANT') {
            return [[{ total_dpias: 0, open_dpias: 0, approved_dpias: 0, high_risk_dpias: 0 }]];
          }
          return [[{ total_dpias: 1, open_dpias: 0, approved_dpias: 1, high_risk_dpias: 0 }]];
        }

        if (q.includes('FROM vendors WHERE tenant_id = ?')) {
          if (mockScenario === 'EMPTY_TENANT') {
            return [[{ total_vendors: 0, high_risk_vendors: 0, avg_vendor_score: null }]];
          }
          return [[{ total_vendors: 1, high_risk_vendors: 0, avg_vendor_score: 75 }]];
        }

        if (q.includes('FROM privacy_incidents WHERE tenant_id = ?')) {
          return [[{ total_incidents: 0, active_incidents: 0, critical_incidents: 0 }]];
        }

        if (q.includes('FROM ropa_records WHERE tenant_id = ?') || q.includes('FROM data_assets WHERE tenant_id = ?')) {
          return [[{ count: mockScenario === 'EMPTY_TENANT' ? 0 : 1 }]];
        }

        if (q.includes('FROM policies WHERE tenant_id = ?')) {
          if (mockScenario === 'EMPTY_TENANT') {
            return [[{ total_policies: 0, draft_policies: 0, pending_approvals: 0, published_policies: 0, rejected_policies: 0 }]];
          }
          return [[{ total_policies: 1, draft_policies: 0, pending_approvals: 0, published_policies: 1, rejected_policies: 0 }]];
        }

        if (q.includes('FROM compliance_controls WHERE tenant_id = ?')) {
          return [[{ total_controls: 0, compliant_controls: 0, at_risk_controls: 0, non_compliant_controls: 0 }]];
        }

        if (q.includes('FROM compliance_evidence WHERE tenant_id = ?')) {
          return [[{ total_evidence: 0, expired_evidence: 0 }]];
        }

        if (q.includes('FROM consent_records c JOIN consent_purposes p')) {
          if (q.includes('WHERE c.id = ?')) {
            consentDetailSqlSeen = q;
            return [[{
              id: Number(params[0]),
              tenant_id: Number(params[1]),
              purpose_id: 5,
              user_id: 42,
              data_subject_type: 'APPLICATION_USER',
              data_subject_identifier: 'app.user@qa.invalid',
              status: 'GRANTED',
              consent_status: 'GRANTED',
              consent_version: '1.0',
              source: 'WEB_FORM',
              purpose_name: 'Marketing',
              purpose_code: 'MKT-01',
              legal_basis: 'CONSENT',
            }]];
          }
          consentListSqlSeen = q;
          return [[
            {
              id: 10,
              tenant_id: Number(params[0]),
              purpose_id: 5,
              user_id: 42,
              data_subject_type: 'APPLICATION_USER',
              data_subject_identifier: 'app.user@qa.invalid',
              status: 'GRANTED',
              consent_status: 'GRANTED',
            },
            {
              id: 11,
              tenant_id: Number(params[0]),
              purpose_id: 5,
              user_id: null,
              data_subject_type: 'EXTERNAL_DATA_SUBJECT',
              data_subject_identifier: 'ext@qa.invalid',
              status: 'DENIED',
              consent_status: 'DENIED',
            },
          ]];
        }

        return [[]];
      },
      getConnection: async () => ({
        beginTransaction: async () => {},
        commit: async () => {},
        rollback: async () => {},
        release: () => {},
        query: async (sql) => {
          if (sql.includes('UPDATE consent_records SET status')) return [{ affectedRows: 0 }];
          return [[]];
        },
      }),
    },
  };
}

describe('Post-UAT Defect Remediations (BUG-UAT-01, BUG-UAT-02, BUG-UAT-03)', () => {
  let dashboardService;
  let consentService;
  let server;
  let baseUrl;
  let secret;

  before(async () => {
    secret = process.env.JWT_SECRET || 'test-jwt-secret-key';
    process.env.JWT_SECRET = secret;
    installDbStub();
    dashboardService = require('../services/dashboardService');
    consentService = require('../services/consentService');

    const app = express();
    app.use(express.json());
    app.use('/api/dashboard', require('../routes/dashboardRoutes'));
    server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    if (server) await new Promise((resolve) => server.close(resolve));
    if (prevDbCache) {
      require.cache[dbModulePath] = prevDbCache;
    } else {
      delete require.cache[dbModulePath];
    }
  });

  it('BUG-UAT-02: returns null (no fabricated 85/90/80 scores) when tenant has zero underlying records', async () => {
    mockScenario = 'EMPTY_TENANT';
    const res = await dashboardService.getComplianceDashboard(999);
    assert.equal(res.kpi.privacy_compliance_score, null);
    assert.equal(res.kpi.dpdp_compliance_score, null);
    assert.equal(res.kpi.vendor_risk_score, null);
    assert.equal(res.kpi.has_privacy_data, false);
    assert.equal(res.kpi.has_dpdp_data, false);
    assert.equal(res.kpi.has_vendor_data, false);
  });

  it('BUG-UAT-02: computes real dynamic KPI scores once tenant records exist', async () => {
    mockScenario = 'POPULATED_TENANT';
    const res = await dashboardService.getComplianceDashboard(1);
    assert.equal(res.kpi.has_privacy_data, true);
    assert.equal(res.kpi.has_dpdp_data, true);
    assert.equal(res.kpi.has_vendor_data, true);
    assert.equal(res.kpi.privacy_compliance_score, 90); // 85 + 5 (active consent)
    assert.equal(res.kpi.dpdp_compliance_score, 86); // 90 - 1*4 (pending DSR)
    assert.equal(res.kpi.vendor_risk_score, 75);
  });

  it('BUG-UAT-01: backend RBAC continues blocking standard USER with 403 on GET /api/dashboard/compliance-overview', async () => {
    mockActiveRoles = [];
    const token = jwt.sign({ userId: 500, tenantId: 1, email: 'user@qa.invalid', roles: [] }, secret);
    const r = await fetch(`${baseUrl}/api/dashboard/compliance-overview`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(r.status, 403);
  });

  it('BUG-UAT-03: getConsents and getConsentById project derived data_subject_type from user_id', async () => {
    const list = await consentService.getConsents(1);
    assert.match(consentListSqlSeen, /CASE WHEN c\.user_id IS NOT NULL THEN 'APPLICATION_USER' ELSE 'EXTERNAL_DATA_SUBJECT' END AS data_subject_type/);
    assert.equal(list[0].data_subject_type, 'APPLICATION_USER');
    assert.equal(list[1].data_subject_type, 'EXTERNAL_DATA_SUBJECT');

    const detail = await consentService.getConsentById(1, 10);
    assert.match(consentDetailSqlSeen, /CASE WHEN c\.user_id IS NOT NULL THEN 'APPLICATION_USER' ELSE 'EXTERNAL_DATA_SUBJECT' END AS data_subject_type/);
    assert.equal(detail.data_subject_type, 'APPLICATION_USER');
    assert.equal(detail.user_id, 42);
  });
});
