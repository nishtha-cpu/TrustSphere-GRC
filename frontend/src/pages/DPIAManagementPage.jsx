import React, { useState, useEffect } from 'react';
import Header from '../components/Header';
import { listDPIAs, createDPIA, updateDPIAStatus, addDPIARemediation } from '../services/dpiaService';

export default function DPIAManagementPage({ onNavigate }) {
  const [dpias, setDpias] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [selectedDPIA, setSelectedDPIA] = useState(null);

  // Form State
  const [formData, setFormData] = useState({
    title: '',
    description: '',
    data_collection_score: 15,
    data_processing_score: 20,
    data_sharing_score: 25,
    data_retention_score: 15,
    security_controls_score: 10,
    executive_summary: ''
  });

  const loadData = async () => {
    try {
      setLoading(true);
      const res = await listDPIAs();
      setDpias(res);
    } catch (err) {
      setError(err.message || 'Failed to load DPIAs');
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
      await createDPIA(formData);
      setShowCreateModal(false);
      loadData();
    } catch (err) {
      alert(err.message || 'Failed to create DPIA');
    }
  };

  const handleStatusChange = async (id, status) => {
    try {
      await updateDPIAStatus(id, { status, reviewer_notes: `Status changed to ${status}` });
      loadData();
      if (selectedDPIA && selectedDPIA.id === id) {
        setSelectedDPIA(null);
      }
    } catch (err) {
      alert(err.message || 'Failed to update status');
    }
  };

  return (
    <div className="app-container">
      <Header activeTab="dpia" onNavigate={onNavigate} />
      <main className="main-content">
        <div className="page-header">
          <div>
            <h1 className="page-title">Privacy Impact Assessment (PIA / DPIA)</h1>
            <p className="page-subtitle">
              Evaluate data collection, processing, sharing, retention, and security control risk profiles.
            </p>
          </div>
          <button className="btn-primary" onClick={() => setShowCreateModal(true)}>+ Initiate DPIA</button>
        </div>

        {loading ? (
          <div className="table-card table-state-container">
            <p className="state-message">Loading DPIA assessments...</p>
          </div>
        ) : error ? (
          <div className="alert-error">{error}</div>
        ) : (
          <div className="table-card">
            <table className="risk-table">
              <thead>
                <tr>
                  <th>Assessment #</th>
                  <th>Title</th>
                  <th>Overall Score</th>
                  <th>Risk Level</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {dpias.map((d) => (
                  <tr key={d.id}>
                    <td className="risk-code">{d.assessment_number}</td>
                    <td style={{ fontWeight: 600 }}>{d.title}</td>
                    <td style={{ fontWeight: 700 }}>{d.overall_risk_score} / 100</td>
                    <td>
                      <span className={`status-badge ${d.risk_level === 'CRITICAL' || d.risk_level === 'HIGH' ? 'status-cancelled' : 'status-granted'}`}>
                        {d.risk_level}
                      </span>
                    </td>
                    <td><span className="status-badge status-planned">{d.status}</span></td>
                    <td>
                      {d.status === 'DRAFT' && (
                        <button className="btn-secondary" style={{ padding: '0.3rem 0.65rem', fontSize: '0.8rem' }} onClick={() => handleStatusChange(d.id, 'IN_REVIEW')}>
                          Submit Review
                        </button>
                      )}
                      {d.status === 'IN_REVIEW' && (
                        <div className="action-buttons">
                          <button className="btn-success" style={{ padding: '0.3rem 0.65rem', fontSize: '0.8rem' }} onClick={() => handleStatusChange(d.id, 'APPROVED')}>
                            Approve
                          </button>
                          <button className="btn-danger" style={{ padding: '0.3rem 0.65rem', fontSize: '0.8rem' }} onClick={() => handleStatusChange(d.id, 'REJECTED')}>
                            Reject
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Modal */}
        {showCreateModal && (
          <div className="modal-backdrop" onClick={() => setShowCreateModal(false)}>
            <div className="modal-card" style={{ maxWidth: '520px' }} onClick={(e) => e.stopPropagation()}>
              <div className="modal-header">
                <h2 className="modal-title">Initiate Privacy Assessment (DPIA)</h2>
                <button type="button" className="btn-close" onClick={() => setShowCreateModal(false)}>&times;</button>
              </div>
              <form onSubmit={handleCreate} className="risk-form">
                <div className="form-group">
                  <label>Title</label>
                  <input type="text" value={formData.title} onChange={(e) => setFormData({ ...formData, title: e.target.value })} required />
                </div>
                <div className="form-group">
                  <label>Executive Summary</label>
                  <textarea rows={3} value={formData.executive_summary} onChange={(e) => setFormData({ ...formData, executive_summary: e.target.value })} />
                </div>
                <div className="form-grid">
                  <div className="form-group">
                    <label>Collection Risk (0-100)</label>
                    <input type="number" value={formData.data_collection_score} onChange={(e) => setFormData({ ...formData, data_collection_score: parseInt(e.target.value) })} />
                  </div>
                  <div className="form-group">
                    <label>Sharing Risk (0-100)</label>
                    <input type="number" value={formData.data_sharing_score} onChange={(e) => setFormData({ ...formData, data_sharing_score: parseInt(e.target.value) })} />
                  </div>
                </div>
                <div className="modal-actions">
                  <button type="button" className="btn-secondary" onClick={() => setShowCreateModal(false)}>Cancel</button>
                  <button type="submit" className="btn-primary">Create Assessment</button>
                </div>
              </form>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
