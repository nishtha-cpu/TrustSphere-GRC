import React, { useEffect, useState } from 'react';
import Header from '../components/Header';
import PolicyVersions from '../components/policy/PolicyVersions';
import PolicyVersionForm from '../components/policy/PolicyVersionForm';
import {
  getPolicyById,
  getPolicyVersions,
  createPolicyVersion,
  submitPolicyForReview,
  startPolicyReview,
  approvePolicy,
  rejectPolicy,
  publishPolicy,
  getPolicyAuditHistory,
  getPolicyDocuments,
  uploadPolicyDocument,
  downloadPolicyDocument,
  deletePolicyDocument,
} from '../services/policyService';
import { getUsers } from '../services/auditService';
import { useAuth } from '../context/AuthContext';
import { hasAnyRole } from '../utils/roleUtils';

const WRITE_ROLES = ['POLICY_MGR', 'TENANT_ADMIN', 'SYSTEM_ADMIN'];
const REVIEW_ROLES = ['POLICY_MGR', 'RISK_MANAGER', 'SEC_OFFICER', 'TENANT_ADMIN', 'SYSTEM_ADMIN'];
const APPROVE_ROLES = ['POLICY_MGR', 'SEC_OFFICER', 'TENANT_ADMIN', 'SYSTEM_ADMIN'];

const WORKFLOW_STEPS = [
  { key: 'DRAFT', label: '1. Draft' },
  { key: 'SUBMITTED_FOR_REVIEW', label: '2. Submitted' },
  { key: 'UNDER_REVIEW', label: '3. Under Review' },
  { key: 'APPROVED', label: '4. Approved' },
  { key: 'PUBLISHED', label: '5. Published' },
];

function formatBytes(bytes) {
  if (!bytes) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function getStepState(stepKey, currentStatus) {
  if (currentStatus === 'REJECTED') {
    if (stepKey === 'DRAFT' || stepKey === 'SUBMITTED_FOR_REVIEW') return 'completed';
    if (stepKey === 'UNDER_REVIEW') return 'rejected';
    return 'pending';
  }
  const order = ['DRAFT', 'SUBMITTED_FOR_REVIEW', 'UNDER_REVIEW', 'APPROVED', 'PUBLISHED'];
  const currentIdx = order.indexOf(currentStatus);
  const stepIdx = order.indexOf(stepKey);
  if (currentIdx < 0) return 'pending';
  if (stepIdx < currentIdx) return 'completed';
  if (stepIdx === currentIdx) return 'active';
  return 'pending';
}

export default function PolicyDetailsPage({ policyId, onNavigate, onBack }) {
  const { user } = useAuth();
  const canWrite = hasAnyRole(user, WRITE_ROLES);
  const canReview = hasAnyRole(user, REVIEW_ROLES);
  const canApprove = hasAnyRole(user, APPROVE_ROLES);

  const [policy, setPolicy] = useState(null);
  const [versions, setVersions] = useState([]);
  const [documents, setDocuments] = useState([]);
  const [auditHistory, setAuditHistory] = useState([]);
  const [users, setUsers] = useState([]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [feedback, setFeedback] = useState(null);
  const [activeTab, setActiveTab] = useState('overview');

  const [showVersionForm, setShowVersionForm] = useState(false);

  // Document Upload State
  const [selectedFile, setSelectedFile] = useState(null);
  const [docVersionId, setDocVersionId] = useState('');
  const [uploadingDoc, setUploadingDoc] = useState(false);
  const [docError, setDocError] = useState(null);

  // Workflow Action Modal State
  const [workflowAction, setWorkflowAction] = useState(null); // 'submit' | 'start' | 'approve' | 'reject' | 'publish'
  const [wfReviewerId, setWfReviewerId] = useState('');
  const [wfApproverId, setWfApproverId] = useState('');
  const [wfComments, setWfComments] = useState('');
  const [wfSubmitting, setWfSubmitting] = useState(false);
  const [wfError, setWfError] = useState(null);

  const loadPolicyDetails = async () => {
    try {
      setLoading(true);
      setError(null);
      const [polData, verData, docData, histData, userList] = await Promise.all([
        getPolicyById(policyId),
        getPolicyVersions(policyId),
        getPolicyDocuments(policyId),
        getPolicyAuditHistory(policyId),
        getUsers().catch(() => []),
      ]);
      setPolicy(polData);
      setVersions(verData || []);
      setDocuments(docData || []);
      setAuditHistory(histData || []);
      setUsers(userList || []);
    } catch (err) {
      console.error('Failed to fetch policy details:', err);
      setError(err.message || 'Failed to load policy details');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (policyId) loadPolicyDetails();
  }, [policyId]);

  const handleCreateVersionSubmit = async (pid, payload) => {
    await createPolicyVersion(pid, payload);
  };

  const handleUploadDocument = async (e) => {
    e.preventDefault();
    if (!selectedFile) {
      setDocError('Please select a document file to upload.');
      return;
    }
    const maxBytes = 10 * 1024 * 1024;
    if (selectedFile.size > maxBytes) {
      setDocError('File exceeds maximum allowed size of 10 MB.');
      return;
    }

    try {
      setUploadingDoc(true);
      setDocError(null);
      await uploadPolicyDocument(policyId, selectedFile, {
        version_id: docVersionId || null,
      });
      setSelectedFile(null);
      setDocVersionId('');
      setFeedback('Policy document uploaded successfully.');
      await loadPolicyDetails();
    } catch (err) {
      setDocError(err.message || 'Failed to upload policy document');
    } finally {
      setUploadingDoc(false);
    }
  };

  const handleDownloadDoc = async (doc) => {
    try {
      await downloadPolicyDocument(policyId, doc.id, doc.original_file_name);
    } catch (err) {
      setDocError(err.message || 'Failed to download policy document');
    }
  };

  const handleDeleteDoc = async (docId) => {
    if (!window.confirm('Remove this policy document attachment?')) return;
    try {
      await deletePolicyDocument(policyId, docId);
      setFeedback('Policy document removed.');
      await loadPolicyDetails();
    } catch (err) {
      setDocError(err.message || 'Failed to remove policy document');
    }
  };

  const openWorkflowDialog = (action) => {
    setWorkflowAction(action);
    setWfReviewerId(policy?.reviewer_id ? String(policy.reviewer_id) : '');
    setWfApproverId(policy?.approver_id ? String(policy.approver_id) : '');
    setWfComments('');
    setWfError(null);
  };

  const handleWorkflowSubmit = async (e) => {
    e.preventDefault();
    if (wfSubmitting) return;
    if (workflowAction === 'reject' && !wfComments.trim()) {
      setWfError('Rejection reason is mandatory.');
      return;
    }

    try {
      setWfSubmitting(true);
      setWfError(null);

      if (workflowAction === 'submit') {
        await submitPolicyForReview(policyId, {
          reviewer_id: wfReviewerId ? Number(wfReviewerId) : null,
          approver_id: wfApproverId ? Number(wfApproverId) : null,
          comments: wfComments || null,
        });
        setFeedback('Policy submitted for review.');
      } else if (workflowAction === 'start') {
        await startPolicyReview(policyId, { comments: wfComments || null });
        setFeedback('Policy moved to Under Review.');
      } else if (workflowAction === 'approve') {
        await approvePolicy(policyId, { approval_comments: wfComments || null });
        setFeedback('Policy approved successfully.');
      } else if (workflowAction === 'reject') {
        await rejectPolicy(policyId, { rejection_reason: wfComments.trim() });
        setFeedback('Policy rejected and returned to author.');
      } else if (workflowAction === 'publish') {
        await publishPolicy(policyId, { comments: wfComments || null });
        setFeedback('Policy published successfully.');
      }

      setWorkflowAction(null);
      await loadPolicyDetails();
    } catch (err) {
      setWfError(err.message || 'Workflow action failed');
    } finally {
      setWfSubmitting(false);
    }
  };

  return (
    <div className="app-container">
      <Header activeTab="policies" onNavigate={onNavigate} />

      <main className="main-content">
        <div className="page-header" style={{ marginBottom: '1rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.85rem', flexWrap: 'wrap' }}>
            <button type="button" className="btn-secondary" onClick={onBack}>
              &larr; Back to Policies
            </button>
            <div>
              <h1 className="page-title" style={{ marginBottom: '0.15rem' }}>
                {policy ? `${policy.policy_code}: ${policy.title}` : 'Policy Details'}
              </h1>
              {policy && (
                <p className="page-subtitle" style={{ margin: 0 }}>
                  {policy.policy_type} &bull; Owner: {policy.owner_name}
                  {policy.reviewer_name && ` • Reviewer: ${policy.reviewer_name}`}
                  {policy.approver_name && ` • Approver: ${policy.approver_name}`}
                </p>
              )}
            </div>
          </div>

          {policy && (
            <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
              {canWrite && ['DRAFT', 'REJECTED'].includes(policy.status) && (
                <button type="button" className="btn-primary" onClick={() => openWorkflowDialog('submit')}>
                  Submit for Review
                </button>
              )}
              {canReview && policy.status === 'SUBMITTED_FOR_REVIEW' && (
                <button type="button" className="btn-secondary" onClick={() => openWorkflowDialog('start')}>
                  Start Review
                </button>
              )}
              {canApprove && ['SUBMITTED_FOR_REVIEW', 'UNDER_REVIEW'].includes(policy.status) && (
                <>
                  <button type="button" className="btn-primary" onClick={() => openWorkflowDialog('approve')}>
                    Approve Policy
                  </button>
                  <button type="button" className="btn-danger" onClick={() => openWorkflowDialog('reject')}>
                    Reject Policy
                  </button>
                </>
              )}
              {canWrite && policy.status === 'APPROVED' && (
                <button type="button" className="btn-primary" onClick={() => openWorkflowDialog('publish')}>
                  Publish Policy
                </button>
              )}
            </div>
          )}
        </div>

        {feedback && <div className="alert-success" style={{ marginBottom: '1rem' }}>{feedback}</div>}
        {error && <div className="alert-error">{error}</div>}
        {loading && <div className="state-message">Loading policy governance workspace...</div>}

        {!loading && policy && (
          <>
            {/* Approval Workflow Progress Stepper */}
            <div className="surface-card" style={{ marginBottom: '1.25rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
                <h2 className="card-title" style={{ margin: 0 }}>Approval Lifecycle</h2>
                <span className="status-pill status-pending">{policy.status.replace(/_/g, ' ')}</span>
              </div>

              <div className="workflow-stepper" data-testid="policy-workflow-stepper">
                {WORKFLOW_STEPS.map((st) => {
                  const state = getStepState(st.key, policy.status);
                  return (
                    <div key={st.key} className={`workflow-step ${state}`}>
                      <span className="workflow-step-dot" aria-hidden="true" />
                      <span>{st.label}</span>
                    </div>
                  );
                })}
              </div>

              {policy.status === 'REJECTED' && policy.rejection_reason && (
                <div className="alert-error" style={{ marginBottom: 0 }}>
                  <strong>Rejection Feedback ({policy.rejected_by_name || 'Reviewer'}):</strong> {policy.rejection_reason}
                </div>
              )}
            </div>

            {/* Sub-Tabs */}
            <div className="tab-bar" style={{ marginBottom: '1.25rem' }}>
              <button
                type="button"
                className={`tab-btn ${activeTab === 'overview' ? 'active' : ''}`}
                onClick={() => setActiveTab('overview')}
              >
                Overview &amp; Timeline
              </button>
              <button
                type="button"
                className={`tab-btn ${activeTab === 'documents' ? 'active' : ''}`}
                onClick={() => setActiveTab('documents')}
              >
                Policy Documents ({documents.length})
              </button>
              <button
                type="button"
                className={`tab-btn ${activeTab === 'versions' ? 'active' : ''}`}
                onClick={() => setActiveTab('versions')}
              >
                Versions &amp; Compare ({versions.length})
              </button>
              <button
                type="button"
                className={`tab-btn ${activeTab === 'history' ? 'active' : ''}`}
                onClick={() => setActiveTab('history')}
              >
                Audit History ({auditHistory.length})
              </button>
            </div>

            {/* TAB 1: OVERVIEW */}
            {activeTab === 'overview' && (
              <div className="overview-grid">
                <div className="surface-card">
                  <h3 className="card-title">Policy Metadata</h3>
                  <div className="detail-list grid-2">
                    <div><strong>Code:</strong> {policy.policy_code}</div>
                    <div><strong>Domain:</strong> {policy.policy_type}</div>
                    <div><strong>Owner:</strong> {policy.owner_name}</div>
                    <div><strong>Status:</strong> {policy.status}</div>
                    <div><strong>Current Version:</strong> {policy.current_version_number || 'None'}</div>
                    <div><strong>Review Date:</strong> {policy.review_date ? String(policy.review_date).split('T')[0] : 'Not set'}</div>
                    <div><strong>Effective Date:</strong> {policy.effective_date ? String(policy.effective_date).split('T')[0] : 'Not set'}</div>
                    <div><strong>Expiry Date:</strong> {policy.expiry_date ? String(policy.expiry_date).split('T')[0] : 'Not set'}</div>
                  </div>
                  {policy.description && (
                    <div style={{ marginTop: '0.85rem', paddingTop: '0.75rem', borderTop: '1px solid var(--border-color)', fontSize: '0.86rem' }}>
                      <strong>Summary:</strong>
                      <p style={{ marginTop: '0.35rem', color: '#334155' }}>{policy.description}</p>
                    </div>
                  )}
                </div>

                <div className="surface-card">
                  <h3 className="card-title">Workflow Sign-Off Details</h3>
                  <div className="detail-list">
                    <div>
                      <strong>Submitted By:</strong> {policy.submitted_by_name || '—'}
                      {policy.submitted_at && ` (${new Date(policy.submitted_at).toLocaleString()})`}
                    </div>
                    <div>
                      <strong>Assigned Reviewer:</strong> {policy.reviewer_name || '—'}
                      {policy.reviewed_at && ` • Reviewed ${new Date(policy.reviewed_at).toLocaleString()}`}
                    </div>
                    <div>
                      <strong>Approver:</strong> {policy.approver_name || '—'}
                      {policy.approved_at && ` • Approved ${new Date(policy.approved_at).toLocaleString()}`}
                    </div>
                    <div>
                      <strong>Published By:</strong> {policy.published_by_name || '—'}
                      {policy.published_at && ` • Published ${new Date(policy.published_at).toLocaleString()}`}
                    </div>
                    {policy.approval_comments && (
                      <div><strong>Approval Notes:</strong> {policy.approval_comments}</div>
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* TAB 2: POLICY DOCUMENTS */}
            {activeTab === 'documents' && (
              <div className="surface-card" data-testid="policy-documents-section">
                <h3 className="card-title">Controlled Policy Documents</h3>
                {docError && <div className="alert-error">{docError}</div>}

                {canWrite && policy.status !== 'ARCHIVED' && (
                  <form onSubmit={handleUploadDocument} className="form-section-box" style={{ marginBottom: '1rem' }}>
                    <div className="form-section-heading">Upload Policy Document</div>
                    <div className="form-grid" style={{ alignItems: 'end' }}>
                      <div className="form-group">
                        <label className="form-label" htmlFor="policy-doc-file">
                          Document File (PDF, DOCX, TXT, MD, CSV, XLSX &bull; Max 10 MB)
                        </label>
                        <input
                          id="policy-doc-file"
                          type="file"
                          className="form-control"
                          accept=".pdf,.doc,.docx,.txt,.md,.csv,.xlsx"
                          onChange={(e) => {
                            setSelectedFile(e.target.files?.[0] || null);
                            setDocError(null);
                          }}
                        />
                      </div>

                      <div className="form-group">
                        <label className="form-label" htmlFor="policy-doc-version">Link to Version (Optional)</label>
                        <select
                          id="policy-doc-version"
                          className="form-control"
                          value={docVersionId}
                          onChange={(e) => setDocVersionId(e.target.value)}
                        >
                          <option value="">General Policy Attachment</option>
                          {versions.map((v) => (
                            <option key={v.id} value={v.id}>
                              {v.version_number} {v.version_label ? `- ${v.version_label}` : ''}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <button type="submit" className="btn-primary" disabled={uploadingDoc}>
                          {uploadingDoc ? 'Uploading...' : 'Upload Document'}
                        </button>
                      </div>
                    </div>
                  </form>
                )}

                {documents.length === 0 ? (
                  <div className="state-message">No documents uploaded for this policy yet.</div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
                    {documents.map((doc) => (
                      <div key={doc.id} className="doc-item-card">
                        <div>
                          <div style={{ fontWeight: 700, color: '#0f172a' }}>{doc.original_file_name}</div>
                          <div style={{ fontSize: '0.76rem', color: '#64748b', marginTop: '0.2rem' }}>
                            {doc.mime_type} &bull; {formatBytes(doc.file_size_bytes)}
                            {doc.version_label && ` • Version: ${doc.version_label}`}
                            {' '}• Uploaded by {doc.uploaded_by_name || doc.uploaded_by_email}
                            {' '}• SHA-256: <code>{String(doc.checksum_sha256 || '').slice(0, 12)}...</code>
                          </div>
                        </div>
                        <div style={{ display: 'flex', gap: '0.5rem' }}>
                          <button
                            type="button"
                            className="btn-secondary"
                            style={{ padding: '0.3rem 0.65rem', fontSize: '0.76rem' }}
                            onClick={() => handleDownloadDoc(doc)}
                          >
                            Download
                          </button>
                          {canWrite && policy.status !== 'ARCHIVED' && (
                            <button
                              type="button"
                              className="btn-danger"
                              style={{ padding: '0.3rem 0.65rem', fontSize: '0.76rem' }}
                              onClick={() => handleDeleteDoc(doc.id)}
                            >
                              Remove
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* TAB 3: VERSIONS & COMPARISON */}
            {activeTab === 'versions' && (
              <div className="surface-card" data-testid="policy-versions-section">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem', flexWrap: 'wrap', gap: '0.75rem' }}>
                  <div>
                    <h3 className="card-title" style={{ margin: 0 }}>Version History &amp; Comparison</h3>
                    <span style={{ fontSize: '0.78rem', color: '#64748b' }}>
                      Approved and published versions are locked to prevent accidental overwriting.
                    </span>
                  </div>
                  {canWrite && policy.status !== 'ARCHIVED' && (
                    <button type="button" className="btn-primary" onClick={() => setShowVersionForm(true)}>
                      + Add New Version
                    </button>
                  )}
                </div>

                <PolicyVersions
                  versions={versions}
                  currentVersionId={policy.current_version_id}
                  onRefresh={loadPolicyDetails}
                  canEdit={canWrite}
                  canApprove={canApprove}
                />
              </div>
            )}

            {/* TAB 4: APPROVAL AUDIT TRAIL */}
            {activeTab === 'history' && (
              <div className="surface-card" data-testid="policy-audit-history">
                <h3 className="card-title">Approval &amp; Governance Audit Trail</h3>
                {auditHistory.length === 0 ? (
                  <div className="state-message">No audit trail events recorded yet.</div>
                ) : (
                  <div className="timeline-list">
                    {auditHistory.map((item) => (
                      <div key={item.id} className="timeline-item">
                        <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.5rem' }}>
                          <strong style={{ fontSize: '0.86rem', color: '#0f172a' }}>
                            {item.action.replace(/_/g, ' ')}
                            {item.from_status && item.to_status && ` (${item.from_status} → ${item.to_status})`}
                          </strong>
                          <span style={{ fontSize: '0.75rem', color: '#64748b' }}>
                            {new Date(item.created_at).toLocaleString()}
                          </span>
                        </div>
                        <div style={{ fontSize: '0.78rem', color: '#475569', marginTop: '0.25rem' }}>
                          Actor: {item.performer_name || item.performer_email || `User #${item.performed_by}`}
                          {item.assigned_reviewer_name && ` • Reviewer: ${item.assigned_reviewer_name}`}
                          {item.assigned_approver_name && ` • Approver: ${item.assigned_approver_name}`}
                        </div>
                        {item.comments && (
                          <div style={{ fontSize: '0.82rem', color: '#1e293b', marginTop: '0.3rem' }}>
                            &ldquo;{item.comments}&rdquo;
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </>
        )}

        {/* Create Version Modal */}
        {showVersionForm && (
          <PolicyVersionForm
            policyId={policyId}
            onClose={() => setShowVersionForm(false)}
            onSuccess={() => {
              setShowVersionForm(false);
              loadPolicyDetails();
            }}
            onSubmitForm={handleCreateVersionSubmit}
          />
        )}

        {/* Workflow Transition Modal */}
        {workflowAction && (
          <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Policy Workflow Action">
            <div className="modal-card" style={{ maxWidth: '500px' }}>
              <div className="modal-header">
                <h3 className="modal-title">
                  {workflowAction === 'submit' && 'Submit Policy for Review'}
                  {workflowAction === 'start' && 'Begin Policy Review'}
                  {workflowAction === 'approve' && 'Approve Policy'}
                  {workflowAction === 'reject' && 'Reject Policy'}
                  {workflowAction === 'publish' && 'Publish Approved Policy'}
                </h3>
                <button type="button" className="btn-secondary" onClick={() => setWorkflowAction(null)} style={{ padding: '0.25rem 0.6rem' }}>
                  &times;
                </button>
              </div>

              {wfError && <div className="alert-error">{wfError}</div>}

              <form onSubmit={handleWorkflowSubmit}>
                {workflowAction === 'submit' && (
                  <>
                    <div className="form-group">
                      <label className="form-label" htmlFor="wf-reviewer">Assign Reviewer (Optional)</label>
                      <select
                        id="wf-reviewer"
                        className="form-control"
                        value={wfReviewerId}
                        onChange={(e) => setWfReviewerId(e.target.value)}
                      >
                        <option value="">Any authorized reviewer</option>
                        {users.map((u) => (
                          <option key={u.id} value={u.id}>{u.name} ({u.email})</option>
                        ))}
                      </select>
                    </div>
                    <div className="form-group" style={{ marginTop: '0.75rem' }}>
                      <label className="form-label" htmlFor="wf-approver">Assign Approver (Optional)</label>
                      <select
                        id="wf-approver"
                        className="form-control"
                        value={wfApproverId}
                        onChange={(e) => setWfApproverId(e.target.value)}
                      >
                        <option value="">Any authorized approver</option>
                        {users.map((u) => (
                          <option key={u.id} value={u.id}>{u.name} ({u.email})</option>
                        ))}
                      </select>
                    </div>
                  </>
                )}

                <div className="form-group" style={{ marginTop: '0.75rem' }}>
                  <label className="form-label" htmlFor="wf-comments">
                    {workflowAction === 'reject' ? 'Rejection Reason *' : 'Review / Approval Comments (Optional)'}
                  </label>
                  <textarea
                    id="wf-comments"
                    className="form-control"
                    rows="3"
                    required={workflowAction === 'reject'}
                    value={wfComments}
                    onChange={(e) => setWfComments(e.target.value)}
                    placeholder={
                      workflowAction === 'reject'
                        ? 'Specify required corrections or missing compliance clauses...'
                        : 'Add optional audit notes...'
                    }
                  />
                </div>

                <div className="modal-actions" style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.65rem', marginTop: '1rem' }}>
                  <button type="button" className="btn-secondary" onClick={() => setWorkflowAction(null)}>
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className={workflowAction === 'reject' ? 'btn-danger' : 'btn-primary'}
                    disabled={wfSubmitting}
                  >
                    {wfSubmitting ? 'Processing...' : 'Confirm Action'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
