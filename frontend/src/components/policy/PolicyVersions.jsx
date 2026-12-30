import React, { useMemo, useState } from 'react';
import {
  reviewPolicyVersion,
  approvePolicyVersion,
  updatePolicyVersion,
} from '../../services/policyService';
import { useAuth } from '../../context/AuthContext';
import { extractRoleCodes } from '../../utils/roleUtils';

const VERSION_STATUS_PILLS = {
  DRAFT: { label: 'Draft', cls: 'status-draft' },
  SUBMITTED_FOR_REVIEW: { label: 'Submitted', cls: 'status-submitted' },
  UNDER_REVIEW: { label: 'Under Review', cls: 'status-pending' },
  APPROVED: { label: 'Approved (Locked)', cls: 'status-approved' },
  REJECTED: { label: 'Rejected', cls: 'status-rejected' },
  PUBLISHED: { label: 'Published (Locked)', cls: 'status-active' },
};

function computeSimpleLineDiff(leftText = '', rightText = '') {
  const leftLines = String(leftText || '').split('\n');
  const rightLines = String(rightText || '').split('\n');
  const leftSet = new Set(leftLines);
  const rightSet = new Set(rightLines);

  return {
    removed: leftLines.map((line) => ({
      text: line,
      kind: rightSet.has(line) ? 'unchanged' : 'removed',
    })),
    added: rightLines.map((line) => ({
      text: line,
      kind: leftSet.has(line) ? 'unchanged' : 'added',
    })),
  };
}

export default function PolicyVersions({
  versions = [],
  currentVersionId,
  onRefresh,
  canEdit = false,
  canApprove = false,
}) {
  const { user } = useAuth();
  const currentUserId = user?.userId || user?.id;
  const roleCodes = extractRoleCodes(user);
  const isAuditorOnly = roleCodes.length > 0 && roleCodes.every((r) => r === 'AUDITOR');

  const [expandedId, setExpandedId] = useState(null);
  const [editingVersion, setEditingVersion] = useState(null);
  const [editForm, setEditForm] = useState({ version_label: '', content: '', change_summary: '' });
  const [compareLeftId, setCompareLeftId] = useState('');
  const [compareRightId, setCompareRightId] = useState('');
  const [processingId, setProcessingId] = useState(null);
  const [actionError, setActionError] = useState(null);

  const toggleExpand = (id) => {
    setExpandedId((prev) => (prev === id ? null : id));
  };

  const handleOpenEditDraft = (ver) => {
    setEditingVersion(ver);
    setEditForm({
      version_label: ver.version_label || '',
      content: ver.content || '',
      change_summary: ver.change_summary || '',
    });
    setActionError(null);
  };

  const handleSaveDraftVersion = async (e) => {
    e.preventDefault();
    if (!editingVersion) return;
    try {
      setProcessingId(editingVersion.id);
      setActionError(null);
      await updatePolicyVersion(editingVersion.id, editForm);
      setEditingVersion(null);
      if (onRefresh) await onRefresh();
    } catch (err) {
      setActionError(err.message || 'Failed to update policy version');
    } finally {
      setProcessingId(null);
    }
  };

  const handleReview = async (versionId) => {
    try {
      setProcessingId(versionId);
      setActionError(null);
      await reviewPolicyVersion(versionId, currentUserId);
      if (onRefresh) await onRefresh();
    } catch (err) {
      setActionError(err.message || 'Failed to review version');
    } finally {
      setProcessingId(null);
    }
  };

  const handleApprove = async (versionId) => {
    try {
      setProcessingId(versionId);
      setActionError(null);
      await approvePolicyVersion(versionId, currentUserId, true);
      if (onRefresh) await onRefresh();
    } catch (err) {
      setActionError(err.message || 'Failed to approve version');
    } finally {
      setProcessingId(null);
    }
  };

  const leftVer = versions.find((v) => String(v.id) === String(compareLeftId));
  const rightVer = versions.find((v) => String(v.id) === String(compareRightId));

  const diffResult = useMemo(() => {
    if (!leftVer || !rightVer) return null;
    return computeSimpleLineDiff(leftVer.content || '', rightVer.content || '');
  }, [leftVer, rightVer]);

  if (!versions || versions.length === 0) {
    return (
      <div className="state-message" style={{ padding: '1.25rem' }}>
        No policy versions created yet. Click &ldquo;+ Add New Version&rdquo; to author the initial version.
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
      {actionError && <div className="alert-error" role="alert">{actionError}</div>}

      {/* Version Comparison Panel when 2+ versions exist */}
      {versions.length >= 2 && (
        <div className="form-section-box" style={{ marginBottom: '0.25rem' }}>
          <div className="form-section-heading">Version Comparison</div>
          <div className="form-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))' }}>
            <div className="form-group">
              <label className="form-label" htmlFor="compare-left-ver">Baseline Version</label>
              <select
                id="compare-left-ver"
                className="form-control"
                value={compareLeftId}
                onChange={(e) => setCompareLeftId(e.target.value)}
              >
                <option value="">Select version to compare...</option>
                {versions.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.version_number} {v.version_label ? `- ${v.version_label}` : ''}
                  </option>
                ))}
              </select>
            </div>
            <div className="form-group">
              <label className="form-label" htmlFor="compare-right-ver">Target Version</label>
              <select
                id="compare-right-ver"
                className="form-control"
                value={compareRightId}
                onChange={(e) => setCompareRightId(e.target.value)}
              >
                <option value="">Select target version...</option>
                {versions.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.version_number} {v.version_label ? `- ${v.version_label}` : ''}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {diffResult && leftVer && rightVer && (
            <div className="diff-viewer-grid" data-testid="version-diff-viewer">
              <div className="diff-pane">
                <div style={{ fontWeight: 700, marginBottom: '0.4rem', color: '#0f172a' }}>
                  {leftVer.version_number} (Baseline)
                </div>
                {diffResult.removed.map((line, i) => (
                  <span key={i} className={`diff-line-${line.kind}`}>
                    {line.kind === 'removed' ? '- ' : '  '}
                    {line.text || ' '}
                  </span>
                ))}
              </div>
              <div className="diff-pane">
                <div style={{ fontWeight: 700, marginBottom: '0.4rem', color: '#0f172a' }}>
                  {rightVer.version_number} (Target)
                </div>
                {diffResult.added.map((line, i) => (
                  <span key={i} className={`diff-line-${line.kind}`}>
                    {line.kind === 'added' ? '+ ' : '  '}
                    {line.text || ' '}
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Version List */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
        {versions.map((ver) => {
          const isCurrent = Number(ver.id) === Number(currentVersionId) || Boolean(ver.is_current);
          const isExpanded = expandedId === ver.id;
          const isLocked =
            Boolean(ver.approved_at) ||
            ['APPROVED', 'PUBLISHED'].includes(ver.status) ||
            isCurrent;
          const badge = VERSION_STATUS_PILLS[ver.status] || {
            label: ver.approved_at ? 'Approved (Locked)' : ver.reviewed_at ? 'Reviewed' : 'Draft',
            cls: ver.approved_at ? 'status-approved' : ver.reviewed_at ? 'status-pending' : 'status-draft',
          };

          return (
            <div key={ver.id} className="doc-item-card" style={{ flexDirection: 'column', alignItems: 'stretch' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                    <strong style={{ fontSize: '0.95rem', color: '#0f172a' }}>{ver.version_number}</strong>
                    {ver.version_label && (
                      <span style={{ color: '#475569', fontSize: '0.84rem' }}>&mdash; {ver.version_label}</span>
                    )}
                    {isCurrent && <span className="status-pill status-active">Current Active</span>}
                    <span className={`status-pill ${badge.cls}`}>{badge.label}</span>
                  </div>
                  <div style={{ fontSize: '0.76rem', color: '#64748b', marginTop: '0.25rem' }}>
                    Author: {ver.created_by_name || ver.created_by_email || `User #${ver.created_by}`}
                    {' '}&bull; Created {new Date(ver.created_at).toLocaleString()}
                    {ver.reviewed_by_name && ` • Reviewed by ${ver.reviewed_by_name}`}
                    {ver.approved_by_name && ` • Approved by ${ver.approved_by_name}`}
                  </div>
                  {ver.change_summary && (
                    <div style={{ fontSize: '0.8rem', color: '#334155', marginTop: '0.25rem' }}>
                      <strong>Change Summary:</strong> {ver.change_summary}
                    </div>
                  )}
                </div>

                <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="btn-secondary"
                    style={{ padding: '0.3rem 0.65rem', fontSize: '0.76rem' }}
                    onClick={() => toggleExpand(ver.id)}
                  >
                    {isExpanded ? 'Hide Content' : 'Inspect Content'}
                  </button>

                  {canEdit && !isAuditorOnly && !isLocked && (
                    <button
                      type="button"
                      className="btn-secondary"
                      style={{ padding: '0.3rem 0.65rem', fontSize: '0.76rem' }}
                      onClick={() => handleOpenEditDraft(ver)}
                    >
                      Edit Draft
                    </button>
                  )}

                  {canApprove && !isAuditorOnly && !ver.reviewed_at && !isLocked && (
                    <button
                      type="button"
                      className="btn-secondary"
                      style={{ padding: '0.3rem 0.65rem', fontSize: '0.76rem' }}
                      onClick={() => handleReview(ver.id)}
                      disabled={processingId === ver.id}
                    >
                      {processingId === ver.id ? 'Processing...' : 'Mark Version Reviewed'}
                    </button>
                  )}

                  {canApprove && !isAuditorOnly && Boolean(ver.reviewed_at) && !isLocked && (
                    <button
                      type="button"
                      className="btn-primary"
                      style={{ padding: '0.3rem 0.65rem', fontSize: '0.76rem' }}
                      onClick={() => handleApprove(ver.id)}
                      disabled={processingId === ver.id}
                    >
                      {processingId === ver.id ? 'Approving...' : 'Approve Version'}
                    </button>
                  )}
                </div>
              </div>

              {isExpanded && (
                <div
                  style={{
                    marginTop: '0.5rem',
                    padding: '0.85rem',
                    backgroundColor: '#ffffff',
                    border: '1px solid #cbd5e1',
                    borderRadius: '8px',
                    whiteSpace: 'pre-wrap',
                    fontSize: '0.84rem',
                    color: '#1e293b',
                    lineHeight: 1.5,
                  }}
                >
                  {ver.content || 'No text content captured for this version.'}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Edit Draft Version Modal */}
      {editingVersion && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Edit Draft Policy Version">
          <div className="modal-card" style={{ maxWidth: '580px' }}>
            <div className="modal-header">
              <h3 className="modal-title">Edit Draft Version {editingVersion.version_number}</h3>
              <button type="button" className="btn-secondary" onClick={() => setEditingVersion(null)} style={{ padding: '0.25rem 0.6rem' }}>
                &times;
              </button>
            </div>
            <form onSubmit={handleSaveDraftVersion}>
              <div className="form-group">
                <label className="form-label">Version Label</label>
                <input
                  type="text"
                  className="form-control"
                  value={editForm.version_label}
                  onChange={(e) => setEditForm((p) => ({ ...p, version_label: e.target.value }))}
                />
              </div>
              <div className="form-group" style={{ marginTop: '0.65rem' }}>
                <label className="form-label">Change Summary</label>
                <input
                  type="text"
                  className="form-control"
                  value={editForm.change_summary}
                  onChange={(e) => setEditForm((p) => ({ ...p, change_summary: e.target.value }))}
                />
              </div>
              <div className="form-group" style={{ marginTop: '0.65rem' }}>
                <label className="form-label">Policy Content</label>
                <textarea
                  rows="5"
                  className="form-control"
                  value={editForm.content}
                  onChange={(e) => setEditForm((p) => ({ ...p, content: e.target.value }))}
                />
              </div>
              <div className="modal-actions" style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.65rem', marginTop: '1rem' }}>
                <button type="button" className="btn-secondary" onClick={() => setEditingVersion(null)}>
                  Cancel
                </button>
                <button type="submit" className="btn-primary" disabled={processingId === editingVersion.id}>
                  {processingId === editingVersion.id ? 'Saving...' : 'Update Draft'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
