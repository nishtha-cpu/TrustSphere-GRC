import React, { useState, useEffect } from 'react';
import Header from '../components/Header';
import { listIncidents, createIncident, updateIncidentStatus } from '../services/incidentService';

export default function IncidentManagementPage({ onNavigate }) {
  const [incidents, setIncidents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [showModal, setShowModal] = useState(false);

  const [formData, setFormData] = useState({
    title: '',
    description: '',
    affected_data_categories: 'Customer Emails, Password Hashes',
    affected_subjects_count: 150,
    severity: 'MEDIUM',
    classification: 'UNAUTHORIZED_ACCESS'
  });

  const loadData = async () => {
    try {
      setLoading(true);
      const res = await listIncidents();
      setIncidents(res);
    } catch (err) {
      setError(err.message || 'Failed to load privacy incidents');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleCreate = async (e) => {
    e.preventDefault();
    try {
      await createIncident(formData);
      setShowModal(false);
      loadData();
    } catch (err) {
      alert(err.message || 'Failed to log privacy incident');
    }
  };

  const handleAdvanceStatus = async (incident, nextStatus) => {
    try {
      await updateIncidentStatus(incident.id, { status: nextStatus, notes: `Advanced to ${nextStatus}` });
      loadData();
    } catch (err) {
      alert(err.message || 'Failed to advance incident status');
    }
  };

  const workflowSteps = ['IDENTIFICATION', 'CLASSIFICATION', 'INVESTIGATION', 'CONTAINMENT', 'NOTIFICATION', 'REMEDIATION', 'CLOSED'];

  return (
    <div className="app-container">
      <Header activeTab="incident" onNavigate={onNavigate} />
      <main className="main-content">
        <div className="page-header">
          <div>
            <h1 className="page-title">Privacy Incident Management</h1>
            <p className="page-subtitle">
              Track 7-stage incident containment lifecycle: Identification → Classification → Investigation → Containment → Notification → Remediation → Closure.
            </p>
          </div>
          <button className="btn-primary" onClick={() => setShowModal(true)}>+ Report Incident</button>
        </div>

        {loading ? (
          <div className="table-card table-state-container">
            <p className="state-message">Loading privacy incident registry...</p>
          </div>
        ) : error ? (
          <div className="alert-error">{error}</div>
        ) : (
          <div className="table-card">
            <table className="risk-table">
              <thead>
                <tr>
                  <th>Incident #</th>
                  <th>Title</th>
                  <th>Severity</th>
                  <th>Affected Subjects</th>
                  <th>Lifecycle Stage</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {incidents.map((inc) => {
                  const currentIdx = workflowSteps.indexOf(inc.status);
                  const nextStatus = currentIdx >= 0 && currentIdx < workflowSteps.length - 1 ? workflowSteps[currentIdx + 1] : null;

                  return (
                    <tr key={inc.id}>
                      <td className="risk-code" style={{ color: 'var(--kpi-rose-text)' }}>{inc.incident_number}</td>
                      <td style={{ fontWeight: 600 }}>{inc.title}</td>
                      <td>
                        <span className={`status-badge ${inc.severity === 'CRITICAL' || inc.severity === 'HIGH' ? 'status-cancelled' : 'status-granted'}`}>
                          {inc.severity}
                        </span>
                      </td>
                      <td>{inc.affected_subjects_count} subjects</td>
                      <td><span className="status-badge status-planned">{inc.status}</span></td>
                      <td>
                        {nextStatus && (
                          <button className="btn-secondary" style={{ padding: '0.3rem 0.65rem', fontSize: '0.78rem' }} onClick={() => handleAdvanceStatus(inc, nextStatus)}>
                            Advance to {nextStatus}
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* Create Modal */}
        {showModal && (
          <div className="modal-backdrop" onClick={() => setShowModal(false)}>
            <div className="modal-card" style={{ maxWidth: '520px' }} onClick={(e) => e.stopPropagation()}>
              <div className="modal-header">
                <h2 className="modal-title">Report Privacy Incident</h2>
                <button type="button" className="btn-close" onClick={() => setShowModal(false)}>&times;</button>
              </div>
              <form onSubmit={handleCreate} className="risk-form">
                <div className="form-group">
                  <label>Incident Title</label>
                  <input type="text" value={formData.title} onChange={(e) => setFormData({ ...formData, title: e.target.value })} required />
                </div>
                <div className="form-group">
                  <label>Description</label>
                  <textarea rows={3} value={formData.description} onChange={(e) => setFormData({ ...formData, description: e.target.value })} required />
                </div>
                <div className="form-grid">
                  <div className="form-group">
                    <label>Severity</label>
                    <select value={formData.severity} onChange={(e) => setFormData({ ...formData, severity: e.target.value })}>
                      <option value="LOW">Low</option>
                      <option value="MEDIUM">Medium</option>
                      <option value="HIGH">High</option>
                      <option value="CRITICAL">Critical</option>
                    </select>
                  </div>
                  <div className="form-group">
                    <label>Affected Subjects Count</label>
                    <input type="number" value={formData.affected_subjects_count} onChange={(e) => setFormData({ ...formData, affected_subjects_count: parseInt(e.target.value) })} />
                  </div>
                </div>
                <div className="modal-actions">
                  <button type="button" className="btn-secondary" onClick={() => setShowModal(false)}>Cancel</button>
                  <button type="submit" className="btn-primary">Report Incident</button>
                </div>
              </form>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
