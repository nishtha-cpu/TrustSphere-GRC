import React, { useState, useEffect } from 'react';
import Header from '../components/Header';
import { listVendors, createVendor, createTPRMAssessment } from '../services/tprmService';

export default function TPRMManagementPage({ onNavigate }) {
  const [vendors, setVendors] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [showVendorModal, setShowVendorModal] = useState(false);
  const [selectedVendorForAssessment, setSelectedVendorForAssessment] = useState(null);

  const [vendorForm, setVendorForm] = useState({
    vendor_name: '',
    vendor_type: 'CLOUD_PROVIDER',
    services_provided: 'Managed Infrastructure Hosting & DB',
    data_handled: 'Customer PII, Financial Logs',
    contact_email: 'security@vendor.com'
  });

  const [assessmentForm, setAssessmentForm] = useState({
    sensitivity_score: 70,
    compliance_exposure_score: 60,
    security_controls_score: 80,
    vendor_maturity_score: 75,
    incident_history_score: 85
  });

  const loadData = async () => {
    try {
      setLoading(true);
      const res = await listVendors();
      setVendors(res);
    } catch (err) {
      setError(err.message || 'Failed to load vendors');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleCreateVendor = async (e) => {
    e.preventDefault();
    try {
      await createVendor(vendorForm);
      setShowVendorModal(false);
      loadData();
    } catch (err) {
      alert(err.message || 'Failed to create vendor');
    }
  };

  const handleCreateAssessment = async (e) => {
    e.preventDefault();
    if (!selectedVendorForAssessment) return;
    try {
      await createTPRMAssessment(selectedVendorForAssessment.id, assessmentForm);
      setSelectedVendorForAssessment(null);
      loadData();
    } catch (err) {
      alert(err.message || 'Failed to run TPRM assessment');
    }
  };

  return (
    <div className="app-container">
      <Header activeTab="tprm" onNavigate={onNavigate} />
      <main className="main-content">
        <div className="page-header">
          <div>
            <h1 className="page-title">Third-Party Risk Management (TPRM)</h1>
            <p className="page-subtitle">
              Vendor privacy risk assessments based on weighted BRD formula (Sensitivity 25%, Compliance 20%, Security 25%, Maturity 15%, Incident History 15%).
            </p>
          </div>
          <button className="btn-primary" onClick={() => setShowVendorModal(true)}>+ Register Vendor</button>
        </div>

        {loading ? (
          <div className="table-card table-state-container">
            <p className="state-message">Loading vendor directory...</p>
          </div>
        ) : error ? (
          <div className="alert-error">{error}</div>
        ) : (
          <div className="table-card">
            <table className="risk-table">
              <thead>
                <tr>
                  <th>Vendor Code</th>
                  <th>Vendor Name</th>
                  <th>Type</th>
                  <th>Services Provided</th>
                  <th>Risk Level</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {vendors.map((v) => (
                  <tr key={v.id}>
                    <td className="risk-code">{v.vendor_code}</td>
                    <td style={{ fontWeight: 600 }}>{v.vendor_name}</td>
                    <td><span className="type-badge">{v.vendor_type}</span></td>
                    <td style={{ fontSize: '0.84rem', color: 'var(--text-secondary)' }}>{v.services_provided}</td>
                    <td>
                      <span className={`status-badge ${v.risk_classification === 'CRITICAL' || v.risk_classification === 'HIGH' ? 'status-cancelled' : 'status-granted'}`}>
                        {v.risk_classification}
                      </span>
                    </td>
                    <td>
                      <button className="btn-secondary" style={{ padding: '0.32rem 0.65rem', fontSize: '0.78rem' }} onClick={() => setSelectedVendorForAssessment(v)}>
                        Run Assessment
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Create Vendor Modal */}
        {showVendorModal && (
          <div className="modal-backdrop" onClick={() => setShowVendorModal(false)}>
            <div className="modal-card" style={{ maxWidth: '480px' }} onClick={(e) => e.stopPropagation()}>
              <div className="modal-header">
                <h2 className="modal-title">Register Third-Party Vendor</h2>
                <button type="button" className="btn-close" onClick={() => setShowVendorModal(false)}>&times;</button>
              </div>
              <form onSubmit={handleCreateVendor} className="risk-form">
                <div className="form-group">
                  <label>Vendor Name</label>
                  <input type="text" value={vendorForm.vendor_name} onChange={(e) => setVendorForm({ ...vendorForm, vendor_name: e.target.value })} required />
                </div>
                <div className="form-group">
                  <label>Contact Email</label>
                  <input type="email" value={vendorForm.contact_email} onChange={(e) => setVendorForm({ ...vendorForm, contact_email: e.target.value })} required />
                </div>
                <div className="modal-actions">
                  <button type="button" className="btn-secondary" onClick={() => setShowVendorModal(false)}>Cancel</button>
                  <button type="submit" className="btn-primary">Register</button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* Assessment Modal */}
        {selectedVendorForAssessment && (
          <div className="modal-backdrop" onClick={() => setSelectedVendorForAssessment(null)}>
            <div className="modal-card" style={{ maxWidth: '520px' }} onClick={(e) => e.stopPropagation()}>
              <div className="modal-header">
                <h2 className="modal-title">Assess Vendor: {selectedVendorForAssessment.vendor_name}</h2>
                <button type="button" className="btn-close" onClick={() => setSelectedVendorForAssessment(null)}>&times;</button>
              </div>
              <p style={{ fontSize: '0.82rem', color: 'var(--text-muted)', marginBottom: '1rem' }}>
                Input domain scores (0-100) to calculate weighted BRD risk rating.
              </p>
              <form onSubmit={handleCreateAssessment} className="risk-form">
                <div className="form-grid">
                  <div className="form-group">
                    <label>Data Sensitivity (25%)</label>
                    <input type="number" value={assessmentForm.sensitivity_score} onChange={(e) => setAssessmentForm({ ...assessmentForm, sensitivity_score: parseInt(e.target.value) })} />
                  </div>
                  <div className="form-group">
                    <label>Compliance Exposure (20%)</label>
                    <input type="number" value={assessmentForm.compliance_exposure_score} onChange={(e) => setAssessmentForm({ ...assessmentForm, compliance_exposure_score: parseInt(e.target.value) })} />
                  </div>
                  <div className="form-group">
                    <label>Security Controls (25%)</label>
                    <input type="number" value={assessmentForm.security_controls_score} onChange={(e) => setAssessmentForm({ ...assessmentForm, security_controls_score: parseInt(e.target.value) })} />
                  </div>
                  <div className="form-group">
                    <label>Vendor Maturity (15%)</label>
                    <input type="number" value={assessmentForm.vendor_maturity_score} onChange={(e) => setAssessmentForm({ ...assessmentForm, vendor_maturity_score: parseInt(e.target.value) })} />
                  </div>
                </div>
                <div className="modal-actions">
                  <button type="button" className="btn-secondary" onClick={() => setSelectedVendorForAssessment(null)}>Cancel</button>
                  <button type="submit" className="btn-primary">Calculate &amp; Submit Assessment</button>
                </div>
              </form>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
