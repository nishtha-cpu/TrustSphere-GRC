import React, { useState, useEffect } from 'react';
import Header from '../components/Header';
import TPRMQuestionnaireWorkspace from '../components/tprm/TPRMQuestionnaireWorkspace';
import TPRMQuestionBankTab from '../components/tprm/TPRMQuestionBankTab';
import {
  listVendors,
  createVendor,
  createTPRMAssessment,
  listAssessments,
  listQuestionBankVersions,
  listParticipants,
  createQuestionnaireAssessment,
  shareAssessment,
} from '../services/tprmService';
import { useAuth } from '../context/AuthContext';
import { hasAnyRole } from '../utils/roleUtils';

const INTERNAL_VIEW_ROLES = ['SYSTEM_ADMIN', 'TENANT_ADMIN', 'RISK_MANAGER', 'RISK_MGR', 'SEC_OFFICER', 'AUDITOR', 'POLICY_MGR'];
const EVALUATOR_WRITE_ROLES = ['SYSTEM_ADMIN', 'TENANT_ADMIN', 'RISK_MANAGER', 'RISK_MGR', 'SEC_OFFICER'];

export default function TPRMManagementPage({ onNavigate }) {
  const { user } = useAuth();
  const isInternal = hasAnyRole(user, INTERNAL_VIEW_ROLES);
  const canWrite = hasAnyRole(user, EVALUATOR_WRITE_ROLES);

  const [activeTab, setActiveTab] = useState(isInternal ? 'vendors' : 'assessments');
  const [selectedAssessmentId, setSelectedAssessmentId] = useState(null);

  const [vendors, setVendors] = useState([]);
  const [assessments, setAssessments] = useState([]);
  const [versions, setVersions] = useState([]);
  const [participants, setParticipants] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  // Legacy Register Vendor & Quick Score Assessment Modals
  const [showVendorModal, setShowVendorModal] = useState(false);
  const [selectedVendorForAssessment, setSelectedVendorForAssessment] = useState(null);
  const [vendorForm, setVendorForm] = useState({
    vendor_name: '',
    vendor_type: 'CLOUD_PROVIDER',
    services_provided: 'Managed Infrastructure Hosting & DB',
    data_handled: 'Customer PII, Financial Logs',
    contact_email: 'security@vendor.com',
  });
  const [assessmentForm, setAssessmentForm] = useState({
    sensitivity_score: 70,
    compliance_exposure_score: 60,
    security_controls_score: 80,
    vendor_maturity_score: 75,
    incident_history_score: 85,
  });

  // Official V2.0 Assessment Wizard Modal
  const [showLaunchV2Modal, setShowLaunchV2Modal] = useState(false);
  const [v2Form, setV2Form] = useState({
    vendor_id: '',
    questionnaire_version_id: '',
    application_name: '',
    vendor_address: '',
    scope_of_work: '',
    contract_period: '',
    vendor_respondent_user_id: '',
    vendor_respondent_name: '',
    vendor_respondent_email: '',
    evaluator_spoc_user_id: user?.userId || user?.id || '',
    evaluator_spoc_department: 'GRC / Information Security',
    share_immediately: true,
  });

  useEffect(() => {
    setActiveTab(isInternal ? 'vendors' : 'assessments');
  }, [isInternal]);

  const loadData = async () => {
    try {
      setLoading(true);
      setError(null);
      if (isInternal) {
        const [vRes, aRes, qvRes, pRes] = await Promise.all([
          listVendors(),
          listAssessments(),
          listQuestionBankVersions(),
          canWrite ? listParticipants().catch(() => []) : Promise.resolve([]),
        ]);
        setVendors(vRes || []);
        setAssessments(aRes || []);
        setVersions(qvRes || []);
        setParticipants(pRes || []);
      } else {
        const aRes = await listAssessments();
        setAssessments(aRes || []);
      }
    } catch (err) {
      setError(err.message || 'Failed to load TPRM workspace');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [isInternal]);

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

  const handleOpenLaunchV2 = (preselectedVendor = null) => {
    const activeQv = versions.find((v) => v.status === 'ACTIVE') || versions[0];
    setV2Form({
      vendor_id: preselectedVendor ? String(preselectedVendor.id) : (vendors[0]?.id ? String(vendors[0].id) : ''),
      questionnaire_version_id: activeQv ? String(activeQv.id) : '',
      application_name: preselectedVendor?.services_provided || '',
      vendor_address: '',
      scope_of_work: '',
      contract_period: '',
      vendor_respondent_user_id: '',
      vendor_respondent_name: '',
      vendor_respondent_email: preselectedVendor?.contact_email || '',
      evaluator_spoc_user_id: user?.userId || user?.id ? String(user.userId || user.id) : '',
      evaluator_spoc_department: 'GRC / Information Security',
      share_immediately: true,
    });
    setShowLaunchV2Modal(true);
  };

  const handleCreateV2Submit = async (e) => {
    e.preventDefault();
    try {
      const created = await createQuestionnaireAssessment({
        ...v2Form,
        vendor_id: Number(v2Form.vendor_id),
        questionnaire_version_id: v2Form.questionnaire_version_id ? Number(v2Form.questionnaire_version_id) : undefined,
        vendor_respondent_user_id: v2Form.vendor_respondent_user_id ? Number(v2Form.vendor_respondent_user_id) : undefined,
        evaluator_spoc_user_id: v2Form.evaluator_spoc_user_id ? Number(v2Form.evaluator_spoc_user_id) : undefined,
      });
      setShowLaunchV2Modal(false);
      await loadData();
      setSelectedAssessmentId(created.assessment.id);
    } catch (err) {
      alert(err.message || 'Failed to launch questionnaire assessment');
    }
  };

  const handleQuickShare = async (assessmentId) => {
    try {
      await shareAssessment(assessmentId, {});
      await loadData();
    } catch (err) {
      alert(err.message || 'Failed to share assessment');
    }
  };

  if (selectedAssessmentId) {
    return (
      <div className="app-container">
        <Header activeTab="tprm" onNavigate={onNavigate} />
        <main className="main-content">
          <TPRMQuestionnaireWorkspace
            assessmentId={selectedAssessmentId}
            onBack={() => {
              setSelectedAssessmentId(null);
              loadData();
            }}
          />
        </main>
      </div>
    );
  }

  return (
    <div className="app-container">
      <Header activeTab="tprm" onNavigate={onNavigate} />
      <main className="main-content">
        <div className="page-header">
          <div>
            <h1 className="page-title">Third-Party Risk Management (TPRM)</h1>
            <p className="page-subtitle">
              {isInternal
                ? 'Manage vendors, PrayogBharti Official TPRA V2.0 (109-question) assessments, supporting evidence, and evaluator risk outcomes.'
                : 'Vendor Respondent Portal: Complete assigned PrayogBharti security & privacy questionnaires and upload supporting evidence.'}
            </p>
          </div>
          {canWrite && (
            <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap' }}>
              <button type="button" className="btn-secondary" onClick={() => handleOpenLaunchV2(null)}>
                + Launch Questionnaire V2.0
              </button>
              <button type="button" className="btn-primary" onClick={() => setShowVendorModal(true)}>
                + Register Vendor
              </button>
            </div>
          )}
        </div>

        {/* Navigation Tabs */}
        <div className="tprm-tab-bar">
          {isInternal && (
            <button
              type="button"
              className={`tprm-tab-btn ${activeTab === 'vendors' ? 'active' : ''}`}
              onClick={() => setActiveTab('vendors')}
            >
              Vendor Directory ({vendors.length})
            </button>
          )}
          <button
            type="button"
            className={`tprm-tab-btn ${activeTab === 'assessments' ? 'active' : ''}`}
            onClick={() => setActiveTab('assessments')}
          >
            {isInternal ? `Questionnaire Assessments (${assessments.length})` : `Assigned Questionnaires (${assessments.length})`}
          </button>
          {isInternal && (
            <button
              type="button"
              className={`tprm-tab-btn ${activeTab === 'question-bank' ? 'active' : ''}`}
              onClick={() => setActiveTab('question-bank')}
            >
              Question Bank &amp; Versions
            </button>
          )}
        </div>

        {loading && activeTab !== 'question-bank' ? (
          <div className="table-card table-state-container">
            <p className="state-message">Loading TPRM data...</p>
          </div>
        ) : error ? (
          <div className="alert-error">{error}</div>
        ) : null}

        {/* TAB 1: VENDOR DIRECTORY */}
        {!loading && isInternal && activeTab === 'vendors' && (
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
                {vendors.length === 0 ? (
                  <tr>
                    <td colSpan="6" style={{ textAlign: 'center', padding: '1.75rem', color: 'var(--text-muted)' }}>
                      No third-party vendors registered yet.
                    </td>
                  </tr>
                ) : (
                  vendors.map((v) => (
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
                        <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap' }}>
                          {canWrite && (
                            <>
                              <button
                                type="button"
                                className="btn-secondary"
                                style={{ padding: '0.32rem 0.65rem', fontSize: '0.78rem' }}
                                onClick={() => setSelectedVendorForAssessment(v)}
                              >
                                Run Assessment
                              </button>
                              <button
                                type="button"
                                className="btn-primary"
                                style={{ padding: '0.32rem 0.65rem', fontSize: '0.78rem' }}
                                onClick={() => handleOpenLaunchV2(v)}
                              >
                                TPRA V2.0
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}

        {/* TAB 2: OFFICIAL QUESTIONNAIRE V2.0 ASSESSMENTS */}
        {!loading && activeTab === 'assessments' && (
          <div className="table-card" data-testid="tprm-assessments-table">
            <table className="risk-table">
              <thead>
                <tr>
                  <th>Assessment #</th>
                  <th>Vendor / Application</th>
                  <th>Version</th>
                  <th>Progress</th>
                  <th>Status</th>
                  <th>Risk Outcome</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {assessments.length === 0 ? (
                  <tr>
                    <td colSpan="7" style={{ textAlign: 'center', padding: '1.75rem', color: 'var(--text-muted)' }}>
                      {isInternal
                        ? 'No PrayogBharti V2.0 questionnaire assessments created yet.'
                        : 'No vendor security & privacy questionnaires are currently assigned to you.'}
                    </td>
                  </tr>
                ) : (
                  assessments.map((a) => {
                    const pct = a.total_questions > 0 ? Math.round(((a.answered_questions || 0) / a.total_questions) * 100) : 0;
                    return (
                      <tr key={a.id}>
                        <td style={{ fontWeight: 700 }}>{a.assessment_number}</td>
                        <td>
                          <div style={{ fontWeight: 600 }}>{a.vendor_name}</div>
                          <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>{a.application_name}</div>
                        </td>
                        <td>v{a.questionnaire_version_label || '2.0'}</td>
                        <td>
                          <div>{a.answered_questions || 0} / {a.total_questions || 109} ({pct}%)</div>
                          <div style={{ fontSize: '0.73rem', color: 'var(--text-muted)' }}>
                            {a.evidence_count || 0} evidence &bull; {a.rated_questions || 0} rated
                          </div>
                        </td>
                        <td><span className="status-badge status-granted">{a.status}</span></td>
                        <td>{a.overall_risk_outcome || 'Pending'}</td>
                        <td>
                          <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
                            <button
                              type="button"
                              className="btn-primary"
                              style={{ padding: '0.3rem 0.65rem', fontSize: '0.76rem' }}
                              onClick={() => setSelectedAssessmentId(a.id)}
                            >
                              {isInternal ? 'Open Workspace' : 'Fill Questionnaire'}
                            </button>
                            {canWrite && a.status === 'DRAFT' && (
                              <button
                                type="button"
                                className="btn-secondary"
                                style={{ padding: '0.3rem 0.65rem', fontSize: '0.76rem' }}
                                onClick={() => handleQuickShare(a.id)}
                              >
                                Share
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        )}

        {/* TAB 3: QUESTION BANK MANAGEMENT */}
        {isInternal && activeTab === 'question-bank' && <TPRMQuestionBankTab canManage={canWrite} />}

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
                  <input type="text" className="form-control" value={vendorForm.vendor_name} onChange={(e) => setVendorForm({ ...vendorForm, vendor_name: e.target.value })} required />
                </div>
                <div className="form-group">
                  <label>Contact Email</label>
                  <input type="email" className="form-control" value={vendorForm.contact_email} onChange={(e) => setVendorForm({ ...vendorForm, contact_email: e.target.value })} required />
                </div>
                <div className="modal-actions">
                  <button type="button" className="btn-secondary" onClick={() => setShowVendorModal(false)}>Cancel</button>
                  <button type="submit" className="btn-primary">Register</button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* Legacy Quick Weighted Assessment Modal */}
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
                    <input type="number" className="form-control" value={assessmentForm.sensitivity_score} onChange={(e) => setAssessmentForm({ ...assessmentForm, sensitivity_score: parseInt(e.target.value, 10) })} />
                  </div>
                  <div className="form-group">
                    <label>Compliance Exposure (20%)</label>
                    <input type="number" className="form-control" value={assessmentForm.compliance_exposure_score} onChange={(e) => setAssessmentForm({ ...assessmentForm, compliance_exposure_score: parseInt(e.target.value, 10) })} />
                  </div>
                  <div className="form-group">
                    <label>Security Controls (25%)</label>
                    <input type="number" className="form-control" value={assessmentForm.security_controls_score} onChange={(e) => setAssessmentForm({ ...assessmentForm, security_controls_score: parseInt(e.target.value, 10) })} />
                  </div>
                  <div className="form-group">
                    <label>Vendor Maturity (15%)</label>
                    <input type="number" className="form-control" value={assessmentForm.vendor_maturity_score} onChange={(e) => setAssessmentForm({ ...assessmentForm, vendor_maturity_score: parseInt(e.target.value, 10) })} />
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

        {/* Launch Official Questionnaire V2.0 Modal */}
        {showLaunchV2Modal && (
          <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Create Vendor TPRA V2.0 Assessment">
            <div className="modal-card" style={{ maxWidth: '640px' }} onClick={(e) => e.stopPropagation()}>
              <div className="modal-header">
                <h2 className="modal-title">Create Vendor Security &amp; Privacy Assessment (TPRA V2.0)</h2>
                <button type="button" className="btn-close" onClick={() => setShowLaunchV2Modal(false)}>&times;</button>
              </div>
              <form onSubmit={handleCreateV2Submit} className="risk-form">
                <div className="form-grid">
                  <div className="form-group">
                    <label>Vendor *</label>
                    <select
                      className="form-control"
                      required
                      value={v2Form.vendor_id}
                      onChange={(e) => {
                        const vObj = vendors.find((v) => String(v.id) === e.target.value);
                        setV2Form((p) => ({
                          ...p,
                          vendor_id: e.target.value,
                          application_name: p.application_name || vObj?.services_provided || '',
                          vendor_respondent_email: vObj?.contact_email || p.vendor_respondent_email,
                        }));
                      }}
                    >
                      <option value="">Select vendor...</option>
                      {vendors.map((v) => (
                        <option key={v.id} value={v.id}>{v.vendor_name} ({v.vendor_code})</option>
                      ))}
                    </select>
                  </div>
                  <div className="form-group">
                    <label>Questionnaire Version *</label>
                    <select
                      className="form-control"
                      required
                      value={v2Form.questionnaire_version_id}
                      onChange={(e) => setV2Form((p) => ({ ...p, questionnaire_version_id: e.target.value }))}
                    >
                      {versions.filter((v) => v.status !== 'ARCHIVED').map((v) => (
                        <option key={v.id} value={v.id}>
                          v{v.version_label} {v.is_official ? '(Official Locked — 109 Qs)' : `(${v.question_count} Qs)`}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="form-grid">
                  <div className="form-group">
                    <label>Application / Service Evaluated *</label>
                    <input
                      type="text"
                      className="form-control"
                      required
                      value={v2Form.application_name}
                      onChange={(e) => setV2Form((p) => ({ ...p, application_name: e.target.value }))}
                      placeholder="e.g. Cloud HRIS & Payroll Portal"
                    />
                  </div>
                  <div className="form-group">
                    <label>Contract Period</label>
                    <input
                      type="text"
                      className="form-control"
                      value={v2Form.contract_period}
                      onChange={(e) => setV2Form((p) => ({ ...p, contract_period: e.target.value }))}
                      placeholder="e.g. FY 2027-2029"
                    />
                  </div>
                </div>

                <div className="form-grid">
                  <div className="form-group">
                    <label>Assign Vendor Respondent User</label>
                    <select
                      className="form-control"
                      value={v2Form.vendor_respondent_user_id}
                      onChange={(e) => {
                        const uObj = participants.find((u) => String(u.id) === e.target.value);
                        setV2Form((p) => ({
                          ...p,
                          vendor_respondent_user_id: e.target.value,
                          vendor_respondent_name: uObj ? uObj.name : p.vendor_respondent_name,
                          vendor_respondent_email: uObj ? uObj.email : p.vendor_respondent_email,
                        }));
                      }}
                    >
                      <option value="">Assign by Email / Unlinked</option>
                      {participants.map((u) => (
                        <option key={u.id} value={u.id}>{u.name} ({u.email})</option>
                      ))}
                    </select>
                  </div>
                  <div className="form-group">
                    <label>Assign PrayogBharti Evaluator / SPOC</label>
                    <select
                      className="form-control"
                      value={v2Form.evaluator_spoc_user_id}
                      onChange={(e) => setV2Form((p) => ({ ...p, evaluator_spoc_user_id: e.target.value }))}
                    >
                      {participants.map((u) => (
                        <option key={u.id} value={u.id}>{u.name} ({u.email})</option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="form-group">
                  <label>Brief Scope of Work</label>
                  <input
                    type="text"
                    className="form-control"
                    value={v2Form.scope_of_work}
                    onChange={(e) => setV2Form((p) => ({ ...p, scope_of_work: e.target.value }))}
                    placeholder="Scope of personal data processing and integration points"
                  />
                </div>

                <label style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', fontSize: '0.84rem', marginTop: '0.35rem' }}>
                  <input
                    type="checkbox"
                    checked={v2Form.share_immediately}
                    onChange={(e) => setV2Form((p) => ({ ...p, share_immediately: e.target.checked }))}
                  />
                  Share questionnaire with assigned vendor respondent immediately
                </label>

                <div className="modal-actions">
                  <button type="button" className="btn-secondary" onClick={() => setShowLaunchV2Modal(false)}>Cancel</button>
                  <button type="submit" className="btn-primary">Create V2.0 Assessment</button>
                </div>
              </form>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
