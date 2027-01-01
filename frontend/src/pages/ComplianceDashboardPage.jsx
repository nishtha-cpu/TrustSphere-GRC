import React, { useState, useEffect } from 'react';
import Header from '../components/Header';
import { getComplianceDashboard } from '../services/dashboardService';

export default function ComplianceDashboardPage({ onNavigate }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    async function loadDashboard() {
      try {
        setLoading(true);
        const res = await getComplianceDashboard();
        setData(res);
      } catch (err) {
        console.error('Failed to load compliance dashboard:', err);
        setError(err.message || 'Failed to load compliance dashboard metrics');
      } finally {
        setLoading(false);
      }
    }
    loadDashboard();
  }, []);

  return (
    <div className="app-container">
      <Header activeTab="dashboard" onNavigate={onNavigate} />
      <main className="main-content">
        <div className="page-header">
          <div>
            <h1 className="page-title">Executive Privacy &amp; Compliance Dashboard</h1>
            <p className="page-subtitle">
              Real-time governance oversight, DPDP readiness, risk scoring, and privacy operational metrics.
            </p>
          </div>
        </div>

        {loading ? (
          <div className="table-card table-state-container">
            <p className="state-message">Loading executive dashboard metrics...</p>
          </div>
        ) : error ? (
          <div className="alert-error">{error}</div>
        ) : data ? (
          <div>
            {/* Top Score KPI Cards (Blue, Green, Purple, Rose) */}
            <div className="kpi-grid">
              <div className="kpi-card kpi-card-blue" data-testid="kpi-privacy-score">
                <div>
                  <div className="kpi-label">Privacy Compliance Score</div>
                  <div className="kpi-value kpi-value-blue" style={data.kpi?.privacy_compliance_score == null ? { fontSize: '1.25rem' } : undefined}>
                    {data.kpi?.privacy_compliance_score == null ? 'No data' : `${data.kpi.privacy_compliance_score}%`}
                  </div>
                  <div className="kpi-caption">
                    {data.kpi?.privacy_compliance_score == null
                      ? 'No data available — awaiting records'
                      : 'Real-time database audit status'}
                  </div>
                </div>
                <div className="kpi-icon-box kpi-icon-blue" aria-hidden="true">
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                    <path d="m9 12 2 2 4-4" />
                  </svg>
                </div>
              </div>

              <div className="kpi-card kpi-card-green" data-testid="kpi-dpdp-score">
                <div>
                  <div className="kpi-label">DPDP Compliance Readiness</div>
                  <div className="kpi-value kpi-value-green" style={data.kpi?.dpdp_compliance_score == null ? { fontSize: '1.25rem' } : undefined}>
                    {data.kpi?.dpdp_compliance_score == null ? 'No data' : `${data.kpi.dpdp_compliance_score}%`}
                  </div>
                  <div className="kpi-caption">
                    {data.kpi?.dpdp_compliance_score == null
                      ? 'No data available — awaiting DPDP activity'
                      : 'Rights & Lawful basis compliance'}
                  </div>
                </div>
                <div className="kpi-icon-box kpi-icon-green" aria-hidden="true">
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" />
                    <polyline points="22 4 12 14.01 9 11.01" />
                  </svg>
                </div>
              </div>

              <div className="kpi-card kpi-card-purple" data-testid="kpi-vendor-score">
                <div>
                  <div className="kpi-label">Vendor Risk Rating</div>
                  <div className="kpi-value kpi-value-purple" style={data.kpi?.vendor_risk_score == null ? { fontSize: '1.25rem' } : undefined}>
                    {data.kpi?.vendor_risk_score == null ? 'No data' : `${data.kpi.vendor_risk_score} / 100`}
                  </div>
                  <div className="kpi-caption">
                    {data.kpi?.vendor_risk_score == null
                      ? 'No data available — no vendors assessed'
                      : 'Weighted TPRM assessment score'}
                  </div>
                </div>
                <div className="kpi-icon-box kpi-icon-purple" aria-hidden="true">
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <rect x="2" y="7" width="20" height="14" rx="2" />
                    <path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16" />
                  </svg>
                </div>
              </div>

              <div className="kpi-card kpi-card-rose">
                <div>
                  <div className="kpi-label">Active Privacy Incidents</div>
                  <div className="kpi-value kpi-value-rose">{data.kpi?.active_incidents || 0}</div>
                  <div className="kpi-caption">Under investigation / containment</div>
                </div>
                <div className="kpi-icon-box kpi-icon-rose" aria-hidden="true">
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
                    <line x1="12" y1="9" x2="12" y2="13" />
                    <line x1="12" y1="17" x2="12.01" y2="17" />
                  </svg>
                </div>
              </div>
            </div>

            {/* Middle Grid: Operational Modules Summary */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: '1.25rem', marginBottom: '2rem' }}>
              {/* DPRM / Rights Card */}
              <div className="surface-card">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem', paddingBottom: '0.65rem', borderBottom: '1px solid var(--card-border)' }}>
                  <h3 style={{ fontSize: '1rem', fontWeight: 700, color: 'var(--text-main)', margin: 0 }}>
                    Data Principal Rights (DPRM)
                  </h3>
                  <button
                    type="button"
                    className="btn-secondary"
                    style={{ padding: '0.32rem 0.65rem', fontSize: '0.76rem' }}
                    onClick={() => onNavigate && onNavigate('dprm')}
                  >
                    View DPRM
                  </button>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '0.65rem', textAlign: 'center' }}>
                  <div className="mini-stat-box mini-stat-box-purple">
                    <div style={{ fontSize: '1.45rem', fontWeight: 800, color: 'var(--kpi-purple-text)' }}>{data.dsrs?.total || 0}</div>
                    <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)', fontWeight: 500 }}>Total Requests</div>
                  </div>
                  <div className="mini-stat-box mini-stat-box-amber">
                    <div style={{ fontSize: '1.45rem', fontWeight: 800, color: 'var(--kpi-amber-text)' }}>{data.dsrs?.pending || 0}</div>
                    <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)', fontWeight: 500 }}>Pending Action</div>
                  </div>
                  <div className="mini-stat-box mini-stat-box-green">
                    <div style={{ fontSize: '1.45rem', fontWeight: 800, color: 'var(--kpi-green-text)' }}>{data.dsrs?.completed || 0}</div>
                    <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)', fontWeight: 500 }}>Resolved</div>
                  </div>
                </div>
              </div>

              {/* Consent Management Summary */}
              <div className="surface-card">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem', paddingBottom: '0.65rem', borderBottom: '1px solid var(--card-border)' }}>
                  <h3 style={{ fontSize: '1rem', fontWeight: 700, color: 'var(--text-main)', margin: 0 }}>
                    Consent Statistics
                  </h3>
                  <button
                    type="button"
                    className="btn-secondary"
                    style={{ padding: '0.32rem 0.65rem', fontSize: '0.76rem' }}
                    onClick={() => onNavigate && onNavigate('consent')}
                  >
                    View Consents
                  </button>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '0.65rem', textAlign: 'center' }}>
                  <div className="mini-stat-box mini-stat-box-green">
                    <div style={{ fontSize: '1.45rem', fontWeight: 800, color: 'var(--kpi-green-text)' }}>{data.consents?.active || 0}</div>
                    <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)', fontWeight: 500 }}>Active Granted</div>
                  </div>
                  <div className="mini-stat-box mini-stat-box-rose">
                    <div style={{ fontSize: '1.45rem', fontWeight: 800, color: 'var(--kpi-rose-text)' }}>{data.consents?.withdrawn || 0}</div>
                    <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)', fontWeight: 500 }}>Withdrawn</div>
                  </div>
                  <div className="mini-stat-box mini-stat-box-amber">
                    <div style={{ fontSize: '1.45rem', fontWeight: 800, color: 'var(--kpi-amber-text)' }}>{data.consents?.expired || 0}</div>
                    <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)', fontWeight: 500 }}>Expired</div>
                  </div>
                </div>
              </div>

              {/* DPIA Privacy Assessments */}
              <div className="surface-card">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem', paddingBottom: '0.65rem', borderBottom: '1px solid var(--card-border)' }}>
                  <h3 style={{ fontSize: '1rem', fontWeight: 700, color: 'var(--text-main)', margin: 0 }}>
                    Privacy Impact Assessments (DPIA)
                  </h3>
                  <button
                    type="button"
                    className="btn-secondary"
                    style={{ padding: '0.32rem 0.65rem', fontSize: '0.76rem' }}
                    onClick={() => onNavigate && onNavigate('dpia')}
                  >
                    View DPIA
                  </button>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '0.65rem', textAlign: 'center' }}>
                  <div className="mini-stat-box mini-stat-box-purple">
                    <div style={{ fontSize: '1.45rem', fontWeight: 800, color: 'var(--kpi-purple-text)' }}>{data.dpias?.total || 0}</div>
                    <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)', fontWeight: 500 }}>Total DPIAs</div>
                  </div>
                  <div className="mini-stat-box mini-stat-box-blue">
                    <div style={{ fontSize: '1.45rem', fontWeight: 800, color: 'var(--kpi-blue-text)' }}>{data.dpias?.open || 0}</div>
                    <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)', fontWeight: 500 }}>Open / In Review</div>
                  </div>
                  <div className="mini-stat-box mini-stat-box-rose">
                    <div style={{ fontSize: '1.45rem', fontWeight: 800, color: 'var(--kpi-rose-text)' }}>{data.dpias?.high_risk || 0}</div>
                    <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)', fontWeight: 500 }}>High Risk</div>
                  </div>
                </div>
              </div>

              {/* Policy Approval & Automated Control Readiness */}
              <div className="surface-card">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem', paddingBottom: '0.65rem', borderBottom: '1px solid var(--card-border)' }}>
                  <h3 style={{ fontSize: '1rem', fontWeight: 700, color: 'var(--text-main)', margin: 0 }}>
                    Policy Governance &amp; Controls
                  </h3>
                  <button
                    type="button"
                    className="btn-secondary"
                    style={{ padding: '0.32rem 0.65rem', fontSize: '0.76rem' }}
                    onClick={() => onNavigate && onNavigate('compliance')}
                  >
                    Compliance Hub
                  </button>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '0.65rem', textAlign: 'center' }}>
                  <div className="mini-stat-box mini-stat-box-green">
                    <div style={{ fontSize: '1.45rem', fontWeight: 800, color: 'var(--kpi-green-text)' }}>{data.policies?.published || 0}</div>
                    <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)', fontWeight: 500 }}>Published Policies</div>
                  </div>
                  <div className="mini-stat-box mini-stat-box-amber">
                    <div style={{ fontSize: '1.45rem', fontWeight: 800, color: 'var(--kpi-amber-text)' }}>{data.policies?.pending_approvals || 0}</div>
                    <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)', fontWeight: 500 }}>Pending Approvals</div>
                  </div>
                  <div className="mini-stat-box mini-stat-box-blue">
                    <div style={{ fontSize: '1.45rem', fontWeight: 800, color: 'var(--kpi-blue-text)' }}>
                      {data.compliance_automation?.compliant_controls || 0}/{data.compliance_automation?.total_controls || 0}
                    </div>
                    <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)', fontWeight: 500 }}>Compliant Controls</div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        ) : null}
      </main>
    </div>
  );
}
