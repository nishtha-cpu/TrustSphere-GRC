import React from 'react';

const STATUS_BADGE_MAP = {
  DRAFT: { label: 'Draft', cls: 'status-draft' },
  SUBMITTED_FOR_REVIEW: { label: 'Submitted for Review', cls: 'status-submitted' },
  UNDER_REVIEW: { label: 'Under Review', cls: 'status-pending' },
  APPROVED: { label: 'Approved', cls: 'status-approved' },
  REJECTED: { label: 'Rejected', cls: 'status-rejected' },
  PUBLISHED: { label: 'Published', cls: 'status-active' },
  ARCHIVED: { label: 'Archived', cls: 'status-archived' },
};

const POLICY_TYPE_LABELS = {
  INFORMATION_SECURITY: 'Information Security',
  PRIVACY: 'Privacy',
  ACCESS_CONTROL: 'Access Control',
  INCIDENT_RESPONSE: 'Incident Response',
  BUSINESS_CONTINUITY: 'Business Continuity',
  DATA_RETENTION: 'Data Retention',
  ACCEPTABLE_USE: 'Acceptable Use',
  THIRD_PARTY: 'Third Party',
  OTHER: 'Other',
};

function formatDate(dateString) {
  if (!dateString) return '-';
  const d = new Date(dateString);
  if (Number.isNaN(d.getTime())) return '-';
  return d.toLocaleDateString();
}

export default function PolicyTable({
  policies,
  onView,
  onEdit,
  onDelete,
  deletingId,
  canEdit = true,
  canDelete = true,
}) {
  return (
    <div className="table-card">
      <table className="risk-table">
        <thead>
          <tr>
            <th>Code</th>
            <th>Title</th>
            <th>Type</th>
            <th>Version / Docs</th>
            <th>Status</th>
            <th>Owner</th>
            <th>Review Date</th>
            <th>Actions</th>
          </tr>
        </thead>
        <tbody>
          {!policies || policies.length === 0 ? (
            <tr>
              <td colSpan="8" style={{ textAlign: 'center', padding: '2rem', color: 'var(--text-secondary)' }}>
                No governance policies found for this filter.
              </td>
            </tr>
          ) : (
            policies.map((policy) => {
              const badge = STATUS_BADGE_MAP[policy.status] || { label: policy.status, cls: 'status-draft' };
              return (
                <tr key={policy.id}>
                  <td style={{ fontWeight: 700, color: '#0f172a', fontFamily: 'ui-monospace, Menlo, monospace', fontSize: '0.82rem' }}>
                    {policy.policy_code}
                  </td>
                  <td>
                    <div style={{ fontWeight: 600, color: '#0f172a' }}>{policy.title}</div>
                    {policy.reviewer_name && (
                      <div style={{ fontSize: '0.74rem', color: 'var(--text-secondary)' }}>
                        Reviewer: {policy.reviewer_name}
                      </div>
                    )}
                  </td>
                  <td>{POLICY_TYPE_LABELS[policy.policy_type] || policy.policy_type}</td>
                  <td>
                    <div style={{ fontSize: '0.82rem' }}>
                      {policy.current_version_number ? (
                        <span className="status-pill status-draft">
                          {policy.current_version_number}
                        </span>
                      ) : (
                        <span style={{ color: 'var(--text-muted)' }}>No version</span>
                      )}
                      {Number(policy.document_count || 0) > 0 && (
                        <span className="status-pill status-submitted" style={{ marginLeft: '0.35rem' }}>
                          {policy.document_count} {Number(policy.document_count) === 1 ? 'doc' : 'docs'}
                        </span>
                      )}
                    </div>
                  </td>
                  <td>
                    <span className={`status-pill ${badge.cls}`}>{badge.label}</span>
                  </td>
                  <td>{policy.owner_name || policy.owner_email || `User #${policy.owner_id}`}</td>
                  <td>{formatDate(policy.review_date)}</td>
                  <td>
                    <div className="action-buttons" style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
                      {/* Keep View as first button for E2E & quick access */}
                      <button
                        type="button"
                        className="btn-secondary"
                        style={{ padding: '0.3rem 0.65rem', fontSize: '0.76rem' }}
                        onClick={() => onView(policy.id)}
                        title="Open Policy Details, Documents & Workflow"
                      >
                        View
                      </button>
                      {canEdit && policy.status !== 'ARCHIVED' && (
                        <button
                          type="button"
                          className="btn-secondary"
                          style={{ padding: '0.3rem 0.65rem', fontSize: '0.76rem' }}
                          onClick={() => onEdit(policy)}
                          title="Edit Policy Metadata"
                        >
                          Edit
                        </button>
                      )}
                      {canDelete && (
                        <button
                          type="button"
                          className="btn-danger"
                          style={{ padding: '0.3rem 0.65rem', fontSize: '0.76rem' }}
                          onClick={() => onDelete(policy.id)}
                          disabled={deletingId === policy.id}
                          title="Delete Policy"
                        >
                          {deletingId === policy.id ? 'Deleting...' : 'Delete'}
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
  );
}
