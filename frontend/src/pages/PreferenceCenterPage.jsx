import React, { useState, useEffect } from 'react';
import Header from '../components/Header';
import { useAuth } from '../context/AuthContext';
import {
  getMyPreferences,
  updateMyPreferences,
  getMyConsentHistory,
  downloadMyConsentRecords
} from '../services/consentService';

export default function PreferenceCenterPage({ onNavigate }) {
  const { user } = useAuth();
  const [preferences, setPreferences] = useState([]);
  const [history, setHistory] = useState([]);
  const [activeTab, setActiveTab] = useState('preferences'); // 'preferences' or 'history'
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState(null);
  const [successMsg, setSuccessMsg] = useState(null);

  const loadData = async () => {
    try {
      setLoading(true);
      setError(null);
      const [prefData, histData] = await Promise.all([
        getMyPreferences(),
        getMyConsentHistory()
      ]);
      setPreferences(Array.isArray(prefData) ? prefData : []);
      setHistory(Array.isArray(histData) ? histData : []);
    } catch (err) {
      console.error('Failed to load preference center data:', err);
      setError(err.message || 'Failed to load privacy preferences');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleTogglePreference = (purposeId, currentStatus) => {
    const newStatus = currentStatus === 'GRANTED' ? 'WITHDRAWN' : 'GRANTED';
    setPreferences(prev => prev.map(p => p.purpose_id === purposeId ? { ...p, status: newStatus } : p));
  };

  const handleSavePreferences = async () => {
    try {
      setSaving(true);
      setError(null);
      setSuccessMsg(null);

      const payload = preferences.map(p => ({
        purpose_id: p.purpose_id,
        status: p.status === 'NOT_PROVIDED' ? 'DENIED' : p.status,
        source: 'CUSTOMER_PORTAL'
      }));

      const updatedPref = await updateMyPreferences(payload);
      setPreferences(updatedPref);
      setSuccessMsg('Your privacy preferences have been updated successfully!');
      const histData = await getMyConsentHistory();
      setHistory(histData);
    } catch (err) {
      console.error('Failed to save preferences:', err);
      setError(err.message || 'Failed to save preferences');
    } finally {
      setSaving(false);
    }
  };

  const handleDownload = async (format) => {
    try {
      setDownloading(true);
      const result = await downloadMyConsentRecords(format);

      let blob;
      let filename;
      if (format === 'csv') {
        blob = new Blob([result], { type: 'text/csv' });
        filename = `my_consent_records_${user?.email || 'me'}.csv`;
      } else {
        blob = new Blob([JSON.stringify(result, null, 2)], { type: 'application/json' });
        filename = `my_consent_records_${user?.email || 'me'}.json`;
      }

      const url = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    } catch (err) {
      console.error('Download error:', err);
      alert(err.message || 'Failed to download consent records');
    } finally {
      setDownloading(false);
    }
  };

  const getStatusBadge = (st) => {
    switch (st) {
      case 'GRANTED': return <span className="status-badge status-closed">✓ Granted</span>;
      case 'WITHDRAWN': return <span className="status-badge status-cancelled">⚠️ Withdrawn</span>;
      case 'EXPIRED': return <span className="status-badge status-planned" style={{ background: 'rgba(234, 179, 8, 0.2)', color: '#eab308' }}>⌛ Expired</span>;
      case 'DENIED': return <span className="status-badge status-cancelled">✕ Denied</span>;
      default: return <span className="status-badge status-planned">Not Provided</span>;
    }
  };

  return (
    <div className="app-container">
      <Header activeTab="preferences" onNavigate={onNavigate} />
      <main className="main-content">
        <div className="page-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div>
            <h1 className="page-title">Privacy Preference Center</h1>
            <p className="page-subtitle">
              Self-service privacy controls for {user?.email || 'Data Principal'}. View active processing purposes, toggle preferences, or download your records.
            </p>
          </div>

          <div style={{ display: 'flex', gap: '0.5rem' }}>
            <button
              className="btn-secondary"
              onClick={() => handleDownload('json')}
              disabled={downloading}
            >
              📥 Download Records (JSON)
            </button>
            <button
              className="btn-secondary"
              onClick={() => handleDownload('csv')}
              disabled={downloading}
            >
              📊 Export CSV
            </button>
          </div>
        </div>

        {/* Tab switcher */}
        <div className="tab-bar">
          <button
            type="button"
            className={`tab-btn ${activeTab === 'preferences' ? 'active' : ''}`}
            onClick={() => setActiveTab('preferences')}
          >
            My Processing Preferences ({preferences.length})
          </button>
          <button
            type="button"
            className={`tab-btn ${activeTab === 'history' ? 'active' : ''}`}
            onClick={() => setActiveTab('history')}
          >
            My Consent History ({history.length})
          </button>
        </div>

        {error && (
          <div className="alert-error">
            {error}
          </div>
        )}

        {successMsg && (
          <div className="alert-success">
            &#10003; {successMsg}
          </div>
        )}

        {loading ? (
          <div className="table-card table-state-container">
            <p className="state-message">Loading Privacy Preference Center...</p>
          </div>
        ) : activeTab === 'preferences' ? (
          <div className="table-card">
            <div style={{ padding: '1rem 1.5rem', borderBottom: '1px solid var(--card-border)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem' }}>
              <h2 style={{ fontSize: '1.05rem', color: 'var(--text-main)', margin: 0, fontWeight: 700 }}>Active Data Processing Purposes</h2>
              <button
                className="btn-primary"
                onClick={handleSavePreferences}
                disabled={saving}
              >
                {saving ? 'Saving...' : 'Save Preferences'}
              </button>
            </div>

            {preferences.length === 0 ? (
              <div style={{ padding: '2rem', textAlign: 'center', color: 'var(--text-muted)' }}>
                No active processing purposes configured for this organization.
              </div>
            ) : (
              <div style={{ padding: '1.15rem 1.5rem', display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
                {preferences.map((p) => (
                  <div key={p.purpose_id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '1rem', flexWrap: 'wrap', padding: '1rem 1.15rem', background: 'var(--bg-subtle)', borderRadius: '10px', border: '1px solid var(--card-border)' }}>
                    <div style={{ flex: 1, minWidth: '240px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap', marginBottom: '4px' }}>
                        <span className="risk-code">{p.purpose_code}</span>
                        <h3 style={{ fontSize: '0.98rem', color: 'var(--text-main)', margin: 0, fontWeight: 700 }}>{p.purpose_name}</h3>
                        {getStatusBadge(p.status)}
                      </div>
                      <p style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', margin: '4px 0 8px 0' }}>
                        {p.description || 'No detailed description.'}
                      </p>
                      <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                        Legal Basis: <code>{p.legal_basis}</code> {p.collected_at && `• Collected At: ${p.collected_at}`} {p.expires_at && `• Expires At: ${p.expires_at}`}
                      </div>
                    </div>

                    <div>
                      <button
                        className={p.status === 'GRANTED' ? 'btn-danger' : 'btn-primary'}
                        onClick={() => handleTogglePreference(p.purpose_id, p.status)}
                        disabled={saving}
                      >
                        {p.status === 'GRANTED' ? 'Revoke / Withdraw' : 'Grant Consent'}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : (
          /* My History Tab */
          <div className="surface-card">
            <h2 style={{ fontSize: '1.05rem', color: 'var(--text-main)', marginBottom: '1rem', fontWeight: 700 }}>Personal Consent Audit History</h2>
            {history.length === 0 ? (
              <p style={{ color: 'var(--text-muted)' }}>No consent history records found.</p>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
                {history.map((h) => (
                  <div key={h.id} style={{ padding: '0.9rem 1rem', background: 'var(--bg-subtle)', borderRadius: '8px', border: '1px solid var(--card-border)', borderLeft: '4px solid var(--primary-bright)' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '4px', gap: '0.5rem', flexWrap: 'wrap' }}>
                      <span style={{ fontWeight: 700, color: 'var(--primary)' }}>{h.action} — {h.purpose_name} ({h.purpose_code})</span>
                      <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>{h.performed_at}</span>
                    </div>
                    <div style={{ fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
                      Status Transition: <code>{h.previous_status}</code> &rarr; <code>{h.new_status}</code> | Channel: <code>{h.source}</code>
                    </div>
                    {h.notes && (
                      <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', marginTop: '4px', fontStyle: 'italic' }}>
                        &ldquo;{h.notes}&rdquo;
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
