import React, { useState, useEffect } from 'react';
import Header from '../components/Header';
import { listRoPARecords, createRoPARecord, archiveRoPARecord } from '../services/ropaService';

export default function RoPAManagementPage({ onNavigate }) {
  const [ropas, setRopas] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [showModal, setShowModal] = useState(false);

  const [formData, setFormData] = useState({
    activity_name: '',
    purpose_description: '',
    data_subject_categories: 'Customers, App Users',
    personal_data_categories: 'Name, Email, IP Address, Financial Records',
    legal_basis: 'CONSENT',
    retention_period: '365 Days',
    controller_name: 'Acme Corp Privacy Office',
    security_measures: 'AES-256 Encryption, TLS 1.3, Strict RBAC'
  });

  const loadData = async () => {
    try {
      setLoading(true);
      const res = await listRoPARecords();
      setRopas(res);
    } catch (err) {
      setError(err.message || 'Failed to load RoPA records');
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
      await createRoPARecord(formData);
      setShowModal(false);
      loadData();
    } catch (err) {
      alert(err.message || 'Failed to create RoPA record');
    }
  };

  const handleArchive = async (id) => {
    if (!window.confirm('Archive this Record of Processing Activity?')) return;
    try {
      await archiveRoPARecord(id);
      loadData();
    } catch (err) {
      alert(err.message || 'Failed to archive RoPA record');
    }
  };

  return (
    <div className="app-container">
      <Header activeTab="ropa" onNavigate={onNavigate} />
      <main className="main-content">
        <div className="page-header">
          <div>
            <h1 className="page-title">Records of Processing Activities (RoPA)</h1>
            <p className="page-subtitle">
              Article 30 & DPDP compliant register of personal data processing operations, legal bases, and retention policies.
            </p>
          </div>
          <button className="btn-primary" onClick={() => setShowModal(true)}>+ New Processing Activity</button>
        </div>

        {loading ? (
          <div className="table-card table-state-container">
            <p className="state-message">Loading RoPA register...</p>
          </div>
        ) : error ? (
          <div className="alert-error">{error}</div>
        ) : (
          <div className="table-card">
            <table className="risk-table">
              <thead>
                <tr>
                  <th>RoPA Code</th>
                  <th>Activity Name</th>
                  <th>Legal Basis</th>
                  <th>Personal Data Categories</th>
                  <th>Retention Period</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {ropas.map((r) => (
                  <tr key={r.id}>
                    <td className="risk-code">{r.ropa_code}</td>
                    <td style={{ fontWeight: 600 }}>{r.activity_name}</td>
                    <td><span className="type-badge">{r.legal_basis}</span></td>
                    <td style={{ fontSize: '0.84rem', color: 'var(--text-secondary)' }}>{r.personal_data_categories}</td>
                    <td>{r.retention_period}</td>
                    <td>
                      <span className={`status-badge ${r.status === 'ACTIVE' ? 'status-granted' : 'status-cancelled'}`}>{r.status}</span>
                    </td>
                    <td>
                      {r.status === 'ACTIVE' && (
                        <button className="btn-danger" style={{ padding: '0.3rem 0.65rem', fontSize: '0.78rem' }} onClick={() => handleArchive(r.id)}>
                          Archive
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Modal */}
        {showModal && (
          <div className="modal-backdrop" onClick={() => setShowModal(false)}>
            <div className="modal-card" style={{ maxWidth: '520px' }} onClick={(e) => e.stopPropagation()}>
              <div className="modal-header">
                <h2 className="modal-title">Add Processing Activity (RoPA)</h2>
                <button type="button" className="btn-close" onClick={() => setShowModal(false)}>&times;</button>
              </div>
              <form onSubmit={handleCreate} className="risk-form">
                <div className="form-group">
                  <label>Activity Name</label>
                  <input type="text" value={formData.activity_name} onChange={(e) => setFormData({ ...formData, activity_name: e.target.value })} required />
                </div>
                <div className="form-group">
                  <label>Purpose Description</label>
                  <textarea rows={3} value={formData.purpose_description} onChange={(e) => setFormData({ ...formData, purpose_description: e.target.value })} required />
                </div>
                <div className="form-grid">
                  <div className="form-group">
                    <label>Legal Basis</label>
                    <select value={formData.legal_basis} onChange={(e) => setFormData({ ...formData, legal_basis: e.target.value })}>
                      <option value="CONSENT">Consent</option>
                      <option value="CONTRACT">Contractual Necessity</option>
                      <option value="LEGAL_OBLIGATION">Legal Obligation</option>
                      <option value="LEGITIMATE_INTEREST">Legitimate Interest</option>
                    </select>
                  </div>
                  <div className="form-group">
                    <label>Retention Period</label>
                    <input type="text" value={formData.retention_period} onChange={(e) => setFormData({ ...formData, retention_period: e.target.value })} required />
                  </div>
                </div>
                <div className="modal-actions">
                  <button type="button" className="btn-secondary" onClick={() => setShowModal(false)}>Cancel</button>
                  <button type="submit" className="btn-primary">Create RoPA Record</button>
                </div>
              </form>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
