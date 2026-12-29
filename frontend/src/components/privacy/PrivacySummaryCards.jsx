import React from 'react';

export default function PrivacySummaryCards({ stats, loading = false }) {
  if (loading || !stats) {
    return (
      <div className="overview-container" style={{ marginBottom: '1.5rem' }}>
        <div className="table-card table-state-container" style={{ padding: '1rem' }}>
          <p className="state-message">Loading Privacy Dashboard Metrics...</p>
        </div>
      </div>
    );
  }

  const { consents = {}, purposes = {}, dsr = {} } = stats;

  return (
    <div className="overview-container" style={{ marginBottom: '1.5rem' }}>
      <div className="overview-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '1rem' }}>
        {/* CONSENTS METRICS CARD */}
        <div className="surface-card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.85rem' }}>
            <h3 className="card-title" style={{ fontSize: '0.95rem', margin: 0, borderBottom: 'none', paddingBottom: 0 }}>
              Consent Records
            </h3>
            <span className="risk-code" style={{ fontSize: '0.95rem', fontWeight: 700, color: 'var(--kpi-blue-text)' }}>
              {consents.total || 0} Total
            </span>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.55rem', fontSize: '0.85rem' }}>
            <div className="mini-stat-box mini-stat-box-green">
              <span style={{ color: 'var(--text-muted)', display: 'block', fontSize: '0.73rem' }}>Granted</span>
              <strong style={{ color: 'var(--kpi-green-text)', fontSize: '1.05rem' }}>{consents.granted || 0}</strong>
            </div>

            <div className="mini-stat-box mini-stat-box-rose">
              <span style={{ color: 'var(--text-muted)', display: 'block', fontSize: '0.73rem' }}>Denied</span>
              <strong style={{ color: 'var(--kpi-rose-text)', fontSize: '1.05rem' }}>{consents.denied || 0}</strong>
            </div>

            <div className="mini-stat-box mini-stat-box-amber">
              <span style={{ color: 'var(--text-muted)', display: 'block', fontSize: '0.73rem' }}>Withdrawn</span>
              <strong style={{ color: 'var(--kpi-amber-text)', fontSize: '1.05rem' }}>{consents.withdrawn || 0}</strong>
            </div>

            <div className="mini-stat-box">
              <span style={{ color: 'var(--text-muted)', display: 'block', fontSize: '0.73rem' }}>Expired</span>
              <strong style={{ color: 'var(--text-secondary)', fontSize: '1.05rem' }}>{consents.expired || 0}</strong>
            </div>
          </div>
        </div>

        {/* PROCESSING PURPOSES CARD */}
        <div className="surface-card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.85rem' }}>
            <h3 className="card-title" style={{ fontSize: '0.95rem', margin: 0, borderBottom: 'none', paddingBottom: 0 }}>
              Processing Purposes
            </h3>
            <span className="risk-code" style={{ fontSize: '0.95rem', fontWeight: 700, color: 'var(--kpi-blue-text)' }}>
              {(purposes.active || 0) + (purposes.archived || 0)} Total
            </span>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.55rem', fontSize: '0.85rem' }}>
            <div className="mini-stat-box mini-stat-box-blue" style={{ padding: '0.8rem 0.65rem' }}>
              <span style={{ color: 'var(--text-muted)', display: 'block', fontSize: '0.73rem' }}>Active Purposes</span>
              <strong style={{ color: 'var(--kpi-blue-text)', fontSize: '1.25rem' }}>{purposes.active || 0}</strong>
            </div>

            <div className="mini-stat-box" style={{ padding: '0.8rem 0.65rem' }}>
              <span style={{ color: 'var(--text-muted)', display: 'block', fontSize: '0.73rem' }}>Archived Purposes</span>
              <strong style={{ color: 'var(--text-secondary)', fontSize: '1.25rem' }}>{purposes.archived || 0}</strong>
            </div>
          </div>
        </div>

        {/* DATA SUBJECT REQUESTS (DSR) CARD */}
        <div className="surface-card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.85rem' }}>
            <h3 className="card-title" style={{ fontSize: '0.95rem', margin: 0, borderBottom: 'none', paddingBottom: 0 }}>
              Privacy Requests (DSR)
            </h3>
            <span className="risk-code" style={{ fontSize: '0.95rem', fontWeight: 700, color: 'var(--kpi-purple-text)' }}>
              {dsr.total || 0} Total
            </span>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '0.45rem', fontSize: '0.8rem' }}>
            <div className="mini-stat-box mini-stat-box-blue" style={{ padding: '0.45rem 0.5rem' }}>
              <span style={{ color: 'var(--text-muted)', display: 'block', fontSize: '0.7rem' }}>Received</span>
              <strong style={{ color: 'var(--kpi-blue-text)' }}>{dsr.received || 0}</strong>
            </div>

            <div className="mini-stat-box mini-stat-box-purple" style={{ padding: '0.45rem 0.5rem' }}>
              <span style={{ color: 'var(--text-muted)', display: 'block', fontSize: '0.7rem' }}>In Review</span>
              <strong style={{ color: 'var(--kpi-purple-text)' }}>{dsr.in_review || 0}</strong>
            </div>

            <div className="mini-stat-box mini-stat-box-amber" style={{ padding: '0.45rem 0.5rem' }}>
              <span style={{ color: 'var(--text-muted)', display: 'block', fontSize: '0.7rem' }}>In Progress</span>
              <strong style={{ color: 'var(--kpi-amber-text)' }}>{dsr.in_progress || 0}</strong>
            </div>

            <div className="mini-stat-box mini-stat-box-green" style={{ padding: '0.45rem 0.5rem' }}>
              <span style={{ color: 'var(--text-muted)', display: 'block', fontSize: '0.7rem' }}>Completed</span>
              <strong style={{ color: 'var(--kpi-green-text)' }}>{dsr.completed || 0}</strong>
            </div>

            <div className="mini-stat-box mini-stat-box-rose" style={{ padding: '0.45rem 0.5rem' }}>
              <span style={{ color: 'var(--text-muted)', display: 'block', fontSize: '0.7rem' }}>Rejected</span>
              <strong style={{ color: 'var(--kpi-rose-text)' }}>{dsr.rejected || 0}</strong>
            </div>

            <div className="mini-stat-box" style={{ padding: '0.45rem 0.5rem' }}>
              <span style={{ color: 'var(--text-muted)', display: 'block', fontSize: '0.7rem' }}>Cancelled</span>
              <strong style={{ color: 'var(--text-secondary)' }}>{dsr.cancelled || 0}</strong>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
