import React, { useEffect, useState } from 'react';
import Header from '../components/Header';
import {
  getComplianceOverview,
  getComplianceControls,
  createComplianceControl,
  evaluateComplianceControls,
  seedStarterDpdpControls,
  getControlMappings,
  mapEvidenceToControl,
  unmapEvidenceFromControl,
  getComplianceEvidence,
  uploadComplianceEvidence,
  updateComplianceEvidence,
  downloadComplianceEvidence,
  deleteComplianceEvidence,
  getComplianceTasks,
  createComplianceTask,
  updateComplianceTask,
  getComplianceHistory,
  exportComplianceReport,
} from '../services/complianceService';
import { getUsers } from '../services/auditService';
import { useAuth } from '../context/AuthContext';
import { hasAnyRole } from '../utils/roleUtils';

const WRITE_ROLES = ['SYSTEM_ADMIN', 'TENANT_ADMIN', 'POLICY_MGR', 'RISK_MANAGER', 'SEC_OFFICER'];

const CONTROL_STATUS_META = {
  COMPLIANT: { label: 'Compliant', cls: 'status-compliant' },
  AT_RISK: { label: 'At Risk', cls: 'status-at-risk' },
  NON_COMPLIANT: { label: 'Non-Compliant', cls: 'status-non-compliant' },
  NOT_TESTED: { label: 'Not Tested', cls: 'status-not-tested' },
};

const EVIDENCE_STATUS_META = {
  VALID: { label: 'Valid', cls: 'status-valid' },
  EXPIRING_SOON: { label: 'Expiring Soon', cls: 'status-expiring' },
  EXPIRED: { label: 'Expired', cls: 'status-expired' },
  REVOKED: { label: 'Revoked', cls: 'status-revoked' },
};

function formatDate(d) {
  if (!d) return '—';
  const dt = new Date(d);
  return Number.isNaN(dt.getTime()) ? '—' : dt.toLocaleDateString();
}

export default function ComplianceAutomationPage({ onNavigate }) {
  const { user } = useAuth();
  const canWrite = hasAnyRole(user, WRITE_ROLES);

  const [activeTab, setActiveTab] = useState('overview'); // 'overview' | 'controls' | 'evidence' | 'tasks'
  const [overview, setOverview] = useState(null);
  const [controls, setControls] = useState([]);
  const [evidence, setEvidence] = useState([]);
  const [tasks, setTasks] = useState([]);
  const [history, setHistory] = useState([]);
  const [users, setUsers] = useState([]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [feedback, setFeedback] = useState(null);

  // Filters
  const [frameworkFilter, setFrameworkFilter] = useState('');
  const [controlSearch, setControlSearch] = useState('');

  // Control Modal
  const [showControlModal, setShowControlModal] = useState(false);
  const [controlForm, setControlForm] = useState({
    control_code: '',
    title: '',
    description: '',
    framework: 'DPDP',
    category: 'Privacy Governance',
    automation_rule: 'ACTIVE_PRIVACY_POLICY',
    review_frequency_days: 90,
  });

  // Control-Evidence Mapping Modal
  const [mappingControl, setMappingControl] = useState(null);
  const [mappedItems, setMappedItems] = useState([]);
  const [selectedEvidenceId, setSelectedEvidenceId] = useState('');
  const [mappingNotes, setMappingNotes] = useState('');

  // Evidence Upload Form
  const [evFile, setEvFile] = useState(null);
  const [evTitle, setEvTitle] = useState('');
  const [evExpiresAt, setEvExpiresAt] = useState('');
  const [evControlId, setEvControlId] = useState('');
  const [uploadingEv, setUploadingEv] = useState(false);

  // Task Modal
  const [showTaskModal, setShowTaskModal] = useState(false);
  const [taskForm, setTaskForm] = useState({
    title: '',
    description: '',
    control_id: '',
    assigned_to: '',
    priority: 'MEDIUM',
    due_date: '',
  });

  const loadAll = async () => {
    try {
      setLoading(true);
      setError(null);
      const [ov, ctrl, ev, tsk, hist, usr] = await Promise.all([
        getComplianceOverview(),
        getComplianceControls({ framework: frameworkFilter, search: controlSearch }),
        getComplianceEvidence(),
        getComplianceTasks(),
        getComplianceHistory(),
        getUsers().catch(() => []),
      ]);
      setOverview(ov);
      setControls(ctrl || []);
      setEvidence(ev || []);
      setTasks(tsk || []);
      setHistory(hist || []);
      setUsers(usr || []);
    } catch (err) {
      setError(err.message || 'Failed to load automated compliance data');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, [frameworkFilter, controlSearch]);

  const handleSeedDpdp = async () => {
    try {
      setError(null);
      const res = await seedStarterDpdpControls();
      setFeedback(`Initialized and evaluated ${res.evaluations_count || 8} DPDP controls against live database records.`);
      await loadAll();
    } catch (err) {
      setError(err.message || 'Failed to seed DPDP controls');
    }
  };

  const handleEvaluateAll = async (controlId = null) => {
    try {
      setError(null);
      const res = await evaluateComplianceControls(controlId);
      setFeedback(`Evaluated ${res.count || 0} control(s) using live compliance telemetry.`);
      await loadAll();
    } catch (err) {
      setError(err.message || 'Control evaluation failed');
    }
  };

  const handleExportReport = async (format) => {
    try {
      setError(null);
      if (format === 'csv') {
        await exportComplianceReport('csv');
        setFeedback('Downloaded compliance readiness CSV report.');
      } else {
        const jsonReport = await exportComplianceReport('json');
        const blob = new Blob([JSON.stringify(jsonReport, null, 2)], { type: 'application/json' });
        const url = window.URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'trustsphere-compliance-report.json';
        document.body.appendChild(a);
        a.click();
        a.remove();
        window.URL.revokeObjectURL(url);
        setFeedback('Downloaded compliance readiness JSON report.');
      }
    } catch (err) {
      setError(err.message || 'Failed to export compliance report');
    }
  };

  const handleCreateControlSubmit = async (e) => {
    e.preventDefault();
    try {
      setError(null);
      await createComplianceControl(controlForm);
      setShowControlModal(false);
      setControlForm({
        control_code: '',
        title: '',
        description: '',
        framework: 'DPDP',
        category: 'Privacy Governance',
        automation_rule: 'ACTIVE_PRIVACY_POLICY',
        review_frequency_days: 90,
      });
      setFeedback('Compliance control created.');
      await loadAll();
    } catch (err) {
      setError(err.message || 'Failed to create control');
    }
  };

  const handleOpenMapping = async (control) => {
    try {
      setMappingControl(control);
      const rows = await getControlMappings(control.id);
      setMappedItems(rows || []);
      setSelectedEvidenceId('');
      setMappingNotes('');
    } catch (err) {
      setError(err.message || 'Failed to load control mappings');
    }
  };

  const handleMapEvidenceSubmit = async (e) => {
    e.preventDefault();
    if (!selectedEvidenceId || !mappingControl) return;
    try {
      await mapEvidenceToControl(mappingControl.id, Number(selectedEvidenceId), mappingNotes);
      const rows = await getControlMappings(mappingControl.id);
      setMappedItems(rows || []);
      setSelectedEvidenceId('');
      setMappingNotes('');
      await loadAll();
    } catch (err) {
      setError(err.message || 'Failed to map evidence');
    }
  };

  const handleUnmapEvidence = async (evidenceId) => {
    if (!mappingControl) return;
    try {
      await unmapEvidenceFromControl(mappingControl.id, evidenceId);
      const rows = await getControlMappings(mappingControl.id);
      setMappedItems(rows || []);
      await loadAll();
    } catch (err) {
      setError(err.message || 'Failed to unmap evidence');
    }
  };

  const handleUploadEvidenceSubmit = async (e) => {
    e.preventDefault();
    if (!evTitle.trim() && !evFile) {
      setError('Provide an evidence title and select a file.');
      return;
    }
    try {
      setUploadingEv(true);
      setError(null);
      await uploadComplianceEvidence(evFile, {
        title: evTitle.trim() || evFile?.name,
        source_type: evFile ? 'FILE_UPLOAD' : 'SYSTEM_CHECK',
        expires_at: evExpiresAt || undefined,
        control_id: evControlId || undefined,
      });
      setEvFile(null);
      setEvTitle('');
      setEvExpiresAt('');
      setEvControlId('');
      setFeedback('Evidence artifact saved to vault.');
      await loadAll();
    } catch (err) {
      setError(err.message || 'Failed to upload evidence');
    } finally {
      setUploadingEv(false);
    }
  };

  const handleRenewEvidence = async (ev) => {
    const dt = new Date(Date.now() + 90 * 86400000);
    const nextDate = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
    try {
      await updateComplianceEvidence(ev.id, { renew: true, expires_at: nextDate, notes: 'Renewed freshness window (+90 days)' });
      setFeedback(`Evidence "${ev.title}" renewed until ${nextDate}.`);
      await loadAll();
    } catch (err) {
      setError(err.message || 'Failed to renew evidence');
    }
  };

  const handleRevokeEvidence = async (ev) => {
    if (!window.confirm(`Revoke evidence "${ev.title}"?`)) return;
    try {
      await updateComplianceEvidence(ev.id, { revoke: true, notes: 'Revoked by administrator' });
      setFeedback(`Evidence "${ev.title}" marked REVOKED.`);
      await loadAll();
    } catch (err) {
      setError(err.message || 'Failed to revoke evidence');
    }
  };

  const handleDeleteEvidence = async (evId) => {
    if (!window.confirm('Archive this evidence artifact?')) return;
    try {
      await deleteComplianceEvidence(evId);
      setFeedback('Evidence artifact removed.');
      await loadAll();
    } catch (err) {
      setError(err.message || 'Failed to remove evidence');
    }
  };

  const handleCreateTaskSubmit = async (e) => {
    e.preventDefault();
    try {
      setError(null);
      await createComplianceTask(taskForm);
      setShowTaskModal(false);
      setTaskForm({ title: '', description: '', control_id: '', assigned_to: '', priority: 'MEDIUM', due_date: '' });
      setFeedback('Compliance remediation task created & assigned.');
      await loadAll();
    } catch (err) {
      setError(err.message || 'Failed to create task');
    }
  };

  const handleTaskStatusChange = async (taskId, nextStatus) => {
    try {
      await updateComplianceTask(taskId, { status: nextStatus });
      setFeedback(`Task marked ${nextStatus}.`);
      await loadAll();
    } catch (err) {
      setError(err.message || 'Failed to update task status');
    }
  };

  return (
    <div className="app-container">
      <Header activeTab="compliance" onNavigate={onNavigate} />

      <main className="main-content">
        <div className="page-header">
          <div>
            <h1 className="page-title">Automated Compliance &amp; DPDP Readiness</h1>
            <p className="page-subtitle">
              Continuous control evaluation, cryptographic evidence vault, freshness tracking, and DPDP compliance governance
            </p>
          </div>
          <div style={{ display: 'flex', gap: '0.55rem', flexWrap: 'wrap' }}>
            {canWrite && (
              <>
                <button type="button" className="btn-secondary" onClick={handleSeedDpdp}>
                  Initialize DPDP Controls
                </button>
                <button type="button" className="btn-primary" onClick={() => handleEvaluateAll(null)}>
                  Evaluate All Controls
                </button>
              </>
            )}
            <button type="button" className="btn-secondary" onClick={() => handleExportReport('csv')}>
              Export CSV Report
            </button>
            <button type="button" className="btn-secondary" onClick={() => handleExportReport('json')}>
              Export JSON
            </button>
          </div>
        </div>

        {feedback && <div className="alert-success" style={{ marginBottom: '1rem' }}>{feedback}</div>}
        {error && <div className="alert-error" style={{ marginBottom: '1rem' }}>{error}</div>}

        {/* Top KPI Strip */}
        {overview && (
          <div className="kpi-grid" style={{ marginBottom: '1.35rem' }}>
            <div className="kpi-card kpi-card-blue">
              <div>
                <div className="kpi-label">Control Readiness</div>
                <div className="kpi-value kpi-value-blue">{overview.controls?.readiness_score || 0}%</div>
                <div className="kpi-caption">
                  {overview.controls?.compliant || 0}/{overview.controls?.total || 0} Controls Compliant
                </div>
              </div>
            </div>
            <div className="kpi-card kpi-card-green">
              <div>
                <div className="kpi-label">DPDP Pillar Readiness</div>
                <div className="kpi-value kpi-value-green">{overview.dpdp?.readiness_score || 0}%</div>
                <div className="kpi-caption">
                  {overview.dpdp?.compliant_pillars || 0}/{overview.dpdp?.total_pillars || 7} Pillars Healthy
                </div>
              </div>
            </div>
            <div className="kpi-card kpi-card-purple">
              <div>
                <div className="kpi-label">Evidence Vault</div>
                <div className="kpi-value kpi-value-purple">{overview.evidence?.valid || 0} Valid</div>
                <div className="kpi-caption">
                  {overview.evidence?.expiring_soon || 0} Expiring &bull; {overview.evidence?.expired || 0} Expired
                </div>
              </div>
            </div>
            <div className="kpi-card kpi-card-rose">
              <div>
                <div className="kpi-label">Open Tasks</div>
                <div className="kpi-value kpi-value-rose">{(overview.tasks?.open || 0) + (overview.tasks?.in_progress || 0)}</div>
                <div className="kpi-caption">{overview.tasks?.overdue || 0} Overdue Tasks</div>
              </div>
            </div>
          </div>
        )}

        {/* Navigation Tabs */}
        <div className="tab-bar" style={{ marginBottom: '1.25rem' }}>
          <button type="button" className={`tab-btn ${activeTab === 'overview' ? 'active' : ''}`} onClick={() => setActiveTab('overview')}>
            DPDP Readiness &amp; Pillars
          </button>
          <button type="button" className={`tab-btn ${activeTab === 'controls' ? 'active' : ''}`} onClick={() => setActiveTab('controls')}>
            Controls &amp; Mapping ({controls.length})
          </button>
          <button type="button" className={`tab-btn ${activeTab === 'evidence' ? 'active' : ''}`} onClick={() => setActiveTab('evidence')}>
            Evidence Vault ({evidence.length})
          </button>
          <button type="button" className={`tab-btn ${activeTab === 'tasks' ? 'active' : ''}`} onClick={() => setActiveTab('tasks')}>
            Tasks &amp; Audit History ({tasks.length})
          </button>
        </div>

        {loading && <div className="state-message">Evaluating compliance posture...</div>}

        {/* TAB 1: DPDP READINESS & PILLARS */}
        {!loading && activeTab === 'overview' && overview && (
          <div className="overview-grid">
            <div className="surface-card">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.85rem' }}>
                <h3 className="card-title" style={{ margin: 0 }}>DPDP Compliance Monitoring Matrix</h3>
                <span className="status-pill status-active">{overview.dpdp?.readiness_score || 0}% Ready</span>
              </div>
              <div className="progress-bar-track" style={{ marginBottom: '1rem' }}>
                <div className="progress-bar-fill" style={{ width: `${overview.dpdp?.readiness_score || 0}%` }} />
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
                {(overview.dpdp?.pillars || []).map((pillar) => {
                  const meta = CONTROL_STATUS_META[pillar.status] || CONTROL_STATUS_META.NOT_TESTED;
                  return (
                    <div key={pillar.key} className="doc-item-card" style={{ padding: '0.65rem 0.85rem' }}>
                      <div>
                        <div style={{ fontWeight: 700, color: '#0f172a', fontSize: '0.88rem' }}>{pillar.label}</div>
                        <div style={{ fontSize: '0.76rem', color: '#64748b' }}>{pillar.metric}</div>
                      </div>
                      <span className={`status-pill ${meta.cls}`}>{meta.label}</span>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="surface-card">
              <h3 className="card-title">Audit Readiness &amp; Telemetry Summary</h3>
              <div className="detail-list" style={{ marginBottom: '1rem' }}>
                <div><strong>Compliant Controls:</strong> {overview.controls?.compliant || 0} of {overview.controls?.total || 0}</div>
                <div><strong>At Risk Controls:</strong> {overview.controls?.at_risk || 0}</div>
                <div><strong>Non-Compliant Controls:</strong> {overview.controls?.non_compliant || 0}</div>
                <div><strong>Active Consents vs Withdrawn:</strong> {overview.dpdp?.consent_totals?.granted || 0} Granted / {overview.dpdp?.consent_totals?.withdrawn || 0} Withdrawn</div>
                <div><strong>Evidence Health:</strong> {overview.evidence?.valid || 0} Valid, {overview.evidence?.expiring_soon || 0} Expiring, {overview.evidence?.expired || 0} Expired</div>
                <div><strong>Compliance Tasks:</strong> {overview.tasks?.completed || 0} Completed / {overview.tasks?.total || 0} Total</div>
              </div>

              <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                <button type="button" className="btn-secondary" onClick={() => onNavigate && onNavigate('consent')}>
                  Review Consent Purposes
                </button>
                <button type="button" className="btn-secondary" onClick={() => onNavigate && onNavigate('dprm')}>
                  Review Data Principal Requests
                </button>
                <button type="button" className="btn-secondary" onClick={() => onNavigate && onNavigate('policies')}>
                  Review Policy Approvals
                </button>
              </div>
            </div>
          </div>
        )}

        {/* TAB 2: CONTROLS & EVIDENCE MAPPING */}
        {!loading && activeTab === 'controls' && (
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem', gap: '0.75rem', flexWrap: 'wrap' }}>
              <div style={{ display: 'flex', gap: '0.75rem', flex: 1, flexWrap: 'wrap' }}>
                <input
                  type="text"
                  className="search-input"
                  style={{ minWidth: '220px', flex: 1 }}
                  placeholder="Search control code, title or category..."
                  value={controlSearch}
                  onChange={(e) => setControlSearch(e.target.value)}
                />
                <select className="search-input" value={frameworkFilter} onChange={(e) => setFrameworkFilter(e.target.value)}>
                  <option value="">All Frameworks</option>
                  <option value="DPDP">DPDP</option>
                  <option value="GDPR">GDPR</option>
                  <option value="ISO_27001">ISO 27001</option>
                  <option value="SOC_2">SOC 2</option>
                  <option value="INTERNAL">Internal</option>
                </select>
              </div>
              {canWrite && (
                <button type="button" className="btn-primary" onClick={() => setShowControlModal(true)}>
                  + Add Control
                </button>
              )}
            </div>

            <div className="table-card">
              <table className="risk-table">
                <thead>
                  <tr>
                    <th>Code</th>
                    <th>Control</th>
                    <th>Framework</th>
                    <th>Rule</th>
                    <th>Status</th>
                    <th>Evidence</th>
                    <th>Last Evaluation</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {controls.length === 0 ? (
                    <tr>
                      <td colSpan="8" style={{ textAlign: 'center', padding: '1.75rem', color: '#64748b' }}>
                        No controls found. Click &ldquo;Initialize DPDP Controls&rdquo; or &ldquo;+ Add Control&rdquo;.
                      </td>
                    </tr>
                  ) : (
                    controls.map((ctrl) => {
                      const meta = CONTROL_STATUS_META[ctrl.status] || CONTROL_STATUS_META.NOT_TESTED;
                      return (
                        <tr key={ctrl.id}>
                          <td style={{ fontWeight: 700, fontFamily: 'ui-monospace, Menlo, monospace', fontSize: '0.8rem' }}>
                            {ctrl.control_code}
                          </td>
                          <td>
                            <div style={{ fontWeight: 600, color: '#0f172a' }}>{ctrl.title}</div>
                            {ctrl.last_evaluation_details && (
                              <div style={{ fontSize: '0.74rem', color: '#64748b' }}>{ctrl.last_evaluation_details}</div>
                            )}
                          </td>
                          <td>{ctrl.framework}</td>
                          <td style={{ fontSize: '0.75rem', color: '#475569' }}>{ctrl.automation_rule}</td>
                          <td><span className={`status-pill ${meta.cls}`}>{meta.label}</span></td>
                          <td>{ctrl.evidence_count || 0} mapped</td>
                          <td>{formatDate(ctrl.last_evaluated_at)}</td>
                          <td>
                            <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
                              <button
                                type="button"
                                className="btn-secondary"
                                style={{ padding: '0.28rem 0.6rem', fontSize: '0.75rem' }}
                                onClick={() => handleOpenMapping(ctrl)}
                              >
                                Evidence ({ctrl.evidence_count || 0})
                              </button>
                              {canWrite && (
                                <button
                                  type="button"
                                  className="btn-primary"
                                  style={{ padding: '0.28rem 0.6rem', fontSize: '0.75rem' }}
                                  onClick={() => handleEvaluateAll(ctrl.id)}
                                >
                                  Evaluate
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
          </div>
        )}

        {/* TAB 3: EVIDENCE VAULT */}
        {!loading && activeTab === 'evidence' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1.1rem' }}>
            {canWrite && (
              <div className="surface-card">
                <h3 className="card-title">Upload Compliance Evidence Artifact</h3>
                <form onSubmit={handleUploadEvidenceSubmit}>
                  <div className="form-grid">
                    <div className="form-group">
                      <label className="form-label" htmlFor="ev-title">Evidence Title *</label>
                      <input
                        id="ev-title"
                        type="text"
                        className="form-control"
                        value={evTitle}
                        onChange={(e) => setEvTitle(e.target.value)}
                        placeholder="e.g. Q4 Penetration Test Certificate"
                        required
                      />
                    </div>
                    <div className="form-group">
                      <label className="form-label" htmlFor="ev-file">Artifact File (PDF, DOCX, PNG, JPG, CSV, XLSX, TXT)</label>
                      <input
                        id="ev-file"
                        type="file"
                        className="form-control"
                        accept=".pdf,.doc,.docx,.txt,.md,.csv,.xlsx,.png,.jpg,.jpeg,.json"
                        onChange={(e) => setEvFile(e.target.files?.[0] || null)}
                      />
                    </div>
                    <div className="form-group">
                      <label className="form-label" htmlFor="ev-expiry">Expiry Date (Freshness Window)</label>
                      <input
                        id="ev-expiry"
                        type="date"
                        className="form-control"
                        value={evExpiresAt}
                        onChange={(e) => setEvExpiresAt(e.target.value)}
                      />
                    </div>
                    <div className="form-group">
                      <label className="form-label" htmlFor="ev-ctrl">Map to Control (Optional)</label>
                      <select
                        id="ev-ctrl"
                        className="form-control"
                        value={evControlId}
                        onChange={(e) => setEvControlId(e.target.value)}
                      >
                        <option value="">Unmapped (Vault Only)</option>
                        {controls.map((c) => (
                          <option key={c.id} value={c.id}>{c.control_code} - {c.title}</option>
                        ))}
                      </select>
                    </div>
                  </div>
                  <div style={{ marginTop: '0.85rem', display: 'flex', justifyContent: 'flex-end' }}>
                    <button type="submit" className="btn-primary" disabled={uploadingEv}>
                      {uploadingEv ? 'Uploading...' : 'Save Evidence to Vault'}
                    </button>
                  </div>
                </form>
              </div>
            )}

            <div className="table-card">
              <table className="risk-table">
                <thead>
                  <tr>
                    <th>Title</th>
                    <th>Source / File</th>
                    <th>Freshness Status</th>
                    <th>Collected</th>
                    <th>Expires</th>
                    <th>Mapped Controls</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {evidence.length === 0 ? (
                    <tr>
                      <td colSpan="7" style={{ textAlign: 'center', padding: '1.75rem', color: '#64748b' }}>
                        No evidence artifacts recorded yet.
                      </td>
                    </tr>
                  ) : (
                    evidence.map((ev) => {
                      const effStatus = ev.computed_status || ev.status;
                      const meta = EVIDENCE_STATUS_META[effStatus] || EVIDENCE_STATUS_META.VALID;
                      return (
                        <tr key={ev.id}>
                          <td>
                            <div style={{ fontWeight: 600, color: '#0f172a' }}>{ev.title}</div>
                            {ev.checksum_sha256 && (
                              <div style={{ fontSize: '0.72rem', color: '#64748b' }}>
                                SHA-256: <code>{ev.checksum_sha256.slice(0, 12)}...</code>
                              </div>
                            )}
                          </td>
                          <td>{ev.file_name || ev.source_type}</td>
                          <td><span className={`status-pill ${meta.cls}`}>{meta.label}</span></td>
                          <td>{formatDate(ev.collected_at)}</td>
                          <td>{formatDate(ev.expires_at)}</td>
                          <td>{ev.mapped_controls_count || 0}</td>
                          <td>
                            <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
                              {ev.storage_key && (
                                <button
                                  type="button"
                                  className="btn-secondary"
                                  style={{ padding: '0.28rem 0.6rem', fontSize: '0.74rem' }}
                                  onClick={() => downloadComplianceEvidence(ev.id, ev.file_name)}
                                >
                                  Download
                                </button>
                              )}
                              {canWrite && effStatus !== 'REVOKED' && (
                                <>
                                  <button
                                    type="button"
                                    className="btn-secondary"
                                    style={{ padding: '0.28rem 0.6rem', fontSize: '0.74rem' }}
                                    onClick={() => handleRenewEvidence(ev)}
                                  >
                                    Renew +90d
                                  </button>
                                  <button
                                    type="button"
                                    className="btn-secondary"
                                    style={{ padding: '0.28rem 0.6rem', fontSize: '0.74rem' }}
                                    onClick={() => handleRevokeEvidence(ev)}
                                  >
                                    Revoke
                                  </button>
                                </>
                              )}
                              {canWrite && (
                                <button
                                  type="button"
                                  className="btn-danger"
                                  style={{ padding: '0.28rem 0.6rem', fontSize: '0.74rem' }}
                                  onClick={() => handleDeleteEvidence(ev.id)}
                                >
                                  Delete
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
          </div>
        )}

        {/* TAB 4: TASKS & AUDIT HISTORY */}
        {!loading && activeTab === 'tasks' && (
          <div className="overview-grid">
            <div className="surface-card">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.9rem' }}>
                <h3 className="card-title" style={{ margin: 0 }}>Remediation Tasks</h3>
                {canWrite && (
                  <button type="button" className="btn-primary" style={{ padding: '0.35rem 0.7rem', fontSize: '0.78rem' }} onClick={() => setShowTaskModal(true)}>
                    + Assign Task
                  </button>
                )}
              </div>

              {tasks.length === 0 ? (
                <div className="state-message">No compliance remediation tasks assigned.</div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
                  {tasks.map((t) => (
                    <div key={t.id} className="doc-item-card">
                      <div>
                        <div style={{ fontWeight: 700, color: '#0f172a', fontSize: '0.88rem' }}>{t.title}</div>
                        <div style={{ fontSize: '0.75rem', color: '#64748b' }}>
                          {t.control_code ? `Control: ${t.control_code} • ` : ''}
                          Assignee: {t.assignee_name || 'Unassigned'} &bull; Priority: {t.priority} &bull; Due: {formatDate(t.due_date)}
                        </div>
                      </div>
                      <div style={{ display: 'flex', gap: '0.4rem', alignItems: 'center' }}>
                        <span className={`status-pill ${t.status === 'COMPLETED' ? 'status-compliant' : 'status-pending'}`}>
                          {t.status}
                        </span>
                        {canWrite && t.status !== 'COMPLETED' && (
                          <button
                            type="button"
                            className="btn-primary"
                            style={{ padding: '0.28rem 0.6rem', fontSize: '0.74rem' }}
                            onClick={() => handleTaskStatusChange(t.id, 'COMPLETED')}
                          >
                            Complete
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="surface-card">
              <h3 className="card-title">Evidence &amp; Control Audit Trail</h3>
              {history.length === 0 ? (
                <div className="state-message">No compliance audit events yet.</div>
              ) : (
                <div className="timeline-list">
                  {history.slice(0, 15).map((h) => (
                    <div key={h.id} className="timeline-item">
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.8rem' }}>
                        <strong>{h.action.replace(/_/g, ' ')} ({h.entity_type} #{h.entity_id})</strong>
                        <span style={{ color: '#64748b' }}>{new Date(h.performed_at).toLocaleString()}</span>
                      </div>
                      {h.notes && <div style={{ fontSize: '0.78rem', color: '#334155', marginTop: '0.2rem' }}>{h.notes}</div>}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* Modal: Create Control */}
        {showControlModal && (
          <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Create Compliance Control">
            <div className="modal-card" style={{ maxWidth: '540px' }}>
              <div className="modal-header">
                <h3 className="modal-title">Create Automated Control</h3>
                <button type="button" className="btn-secondary" onClick={() => setShowControlModal(false)}>&times;</button>
              </div>
              <form onSubmit={handleCreateControlSubmit}>
                <div className="form-grid">
                  <div className="form-group">
                    <label className="form-label">Control Code *</label>
                    <input
                      type="text"
                      className="form-control"
                      required
                      value={controlForm.control_code}
                      onChange={(e) => setControlForm((p) => ({ ...p, control_code: e.target.value.toUpperCase() }))}
                      placeholder="e.g. DPDP-CUSTOM-01"
                    />
                  </div>
                  <div className="form-group">
                    <label className="form-label">Framework</label>
                    <select
                      className="form-control"
                      value={controlForm.framework}
                      onChange={(e) => setControlForm((p) => ({ ...p, framework: e.target.value }))}
                    >
                      <option value="DPDP">DPDP</option>
                      <option value="GDPR">GDPR</option>
                      <option value="ISO_27001">ISO 27001</option>
                      <option value="SOC_2">SOC 2</option>
                      <option value="INTERNAL">Internal</option>
                    </select>
                  </div>
                </div>
                <div className="form-group" style={{ marginTop: '0.7rem' }}>
                  <label className="form-label">Control Title *</label>
                  <input
                    type="text"
                    className="form-control"
                    required
                    value={controlForm.title}
                    onChange={(e) => setControlForm((p) => ({ ...p, title: e.target.value }))}
                  />
                </div>
                <div className="form-group" style={{ marginTop: '0.7rem' }}>
                  <label className="form-label">Automation Rule</label>
                  <select
                    className="form-control"
                    value={controlForm.automation_rule}
                    onChange={(e) => setControlForm((p) => ({ ...p, automation_rule: e.target.value }))}
                  >
                    <option value="ACTIVE_PRIVACY_POLICY">Active Published Privacy Policy</option>
                    <option value="CONSENT_PURPOSES_DEFINED">Consent Purposes Active</option>
                    <option value="DSR_SLA_HEALTH">DPRM / DSR SLA Health</option>
                    <option value="ROPA_RECORDS_PRESENT">RoPA Records Maintained</option>
                    <option value="DATA_INVENTORY_MAPPED">Personal Data Inventory Mapped</option>
                    <option value="DPIA_NO_CRITICAL_OPEN">DPIA High/Critical Sign-Off</option>
                    <option value="INCIDENT_CONTAINMENT_HEALTH">Incident Containment Health</option>
                    <option value="VENDOR_RISK_ASSESSED">Vendor Risk Assessed</option>
                    <option value="EVIDENCE_FRESHNESS_CHECK">Evidence Freshness Verification</option>
                    <option value="MANUAL">Manual Attestation</option>
                  </select>
                </div>
                <div className="modal-actions" style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.6rem', marginTop: '1rem' }}>
                  <button type="button" className="btn-secondary" onClick={() => setShowControlModal(false)}>Cancel</button>
                  <button type="submit" className="btn-primary">Create Control</button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* Modal: Map Evidence to Control */}
        {mappingControl && (
          <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Map Evidence to Control">
            <div className="modal-card" style={{ maxWidth: '580px' }}>
              <div className="modal-header">
                <h3 className="modal-title">Evidence Mapping: {mappingControl.control_code}</h3>
                <button type="button" className="btn-secondary" onClick={() => setMappingControl(null)}>&times;</button>
              </div>

              {mappedItems.length === 0 ? (
                <div className="state-message" style={{ marginBottom: '0.85rem' }}>No evidence mapped to this control yet.</div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', marginBottom: '0.85rem' }}>
                  {mappedItems.map((m) => (
                    <div key={m.mapping_id} className="doc-item-card" style={{ padding: '0.5rem 0.75rem' }}>
                      <div>
                        <strong>{m.title}</strong>
                        <div style={{ fontSize: '0.75rem', color: '#64748b' }}>Status: {m.computed_status || m.status}</div>
                      </div>
                      {canWrite && (
                        <button type="button" className="btn-danger" style={{ padding: '0.25rem 0.55rem', fontSize: '0.74rem' }} onClick={() => handleUnmapEvidence(m.id)}>
                          Unmap
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {canWrite && (
                <form onSubmit={handleMapEvidenceSubmit} className="form-section-box" style={{ marginBottom: 0 }}>
                  <div className="form-section-heading">Link Existing Evidence Artifact</div>
                  <div className="form-group">
                    <select className="form-control" value={selectedEvidenceId} onChange={(e) => setSelectedEvidenceId(e.target.value)} required>
                      <option value="">Select evidence from vault...</option>
                      {evidence.map((ev) => (
                        <option key={ev.id} value={ev.id}>{ev.title} ({ev.computed_status || ev.status})</option>
                      ))}
                    </select>
                  </div>
                  <div className="form-group" style={{ marginTop: '0.55rem' }}>
                    <input
                      type="text"
                      className="form-control"
                      placeholder="Mapping rationale / control coverage note"
                      value={mappingNotes}
                      onChange={(e) => setMappingNotes(e.target.value)}
                    />
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '0.75rem', gap: '0.5rem' }}>
                    <button type="button" className="btn-secondary" onClick={() => setMappingControl(null)}>Close</button>
                    <button type="submit" className="btn-primary">Map Evidence</button>
                  </div>
                </form>
              )}
            </div>
          </div>
        )}

        {/* Modal: Assign Task */}
        {showTaskModal && (
          <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Create Compliance Task">
            <div className="modal-card" style={{ maxWidth: '500px' }}>
              <div className="modal-header">
                <h3 className="modal-title">Assign Compliance Task</h3>
                <button type="button" className="btn-secondary" onClick={() => setShowTaskModal(false)}>&times;</button>
              </div>
              <form onSubmit={handleCreateTaskSubmit}>
                <div className="form-group">
                  <label className="form-label">Task Title *</label>
                  <input
                    type="text"
                    className="form-control"
                    required
                    value={taskForm.title}
                    onChange={(e) => setTaskForm((p) => ({ ...p, title: e.target.value }))}
                  />
                </div>
                <div className="form-grid" style={{ marginTop: '0.65rem' }}>
                  <div className="form-group">
                    <label className="form-label">Assignee</label>
                    <select className="form-control" value={taskForm.assigned_to} onChange={(e) => setTaskForm((p) => ({ ...p, assigned_to: e.target.value }))}>
                      <option value="">Unassigned</option>
                      {users.map((u) => (
                        <option key={u.id} value={u.id}>{u.name} ({u.email})</option>
                      ))}
                    </select>
                  </div>
                  <div className="form-group">
                    <label className="form-label">Priority</label>
                    <select className="form-control" value={taskForm.priority} onChange={(e) => setTaskForm((p) => ({ ...p, priority: e.target.value }))}>
                      <option value="LOW">Low</option>
                      <option value="MEDIUM">Medium</option>
                      <option value="HIGH">High</option>
                      <option value="CRITICAL">Critical</option>
                    </select>
                  </div>
                </div>
                <div className="form-grid" style={{ marginTop: '0.65rem' }}>
                  <div className="form-group">
                    <label className="form-label">Linked Control</label>
                    <select className="form-control" value={taskForm.control_id} onChange={(e) => setTaskForm((p) => ({ ...p, control_id: e.target.value }))}>
                      <option value="">General Compliance</option>
                      {controls.map((c) => (
                        <option key={c.id} value={c.id}>{c.control_code}</option>
                      ))}
                    </select>
                  </div>
                  <div className="form-group">
                    <label className="form-label">Due Date</label>
                    <input type="date" className="form-control" value={taskForm.due_date} onChange={(e) => setTaskForm((p) => ({ ...p, due_date: e.target.value }))} />
                  </div>
                </div>
                <div className="modal-actions" style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.6rem', marginTop: '1rem' }}>
                  <button type="button" className="btn-secondary" onClick={() => setShowTaskModal(false)}>Cancel</button>
                  <button type="submit" className="btn-primary">Assign Task</button>
                </div>
              </form>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
