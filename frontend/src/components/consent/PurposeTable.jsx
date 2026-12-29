import React from 'react';
import { getLegalBasisLabel, getStatusClass, getStatusLabel } from './purposeMeta';

export default function PurposeTable({
  purposes = [],
  loading = false,
  error = null,
  onView,
  onEdit,
  onArchive,
  archivingId = null,
  canEdit = true,
  canArchive = true
}) {

  if (loading) {
    return (
      <div className="table-card table-state-container">
        <p className="state-message">Loading consent processing purposes...</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="table-card table-state-container error-state">
        <p className="state-message">{error}</p>
      </div>
    );
  }

  if (!purposes || purposes.length === 0) {
    return (
      <div className="table-card table-state-container">
        <p className="state-message">No consent purposes found matching the criteria.</p>
      </div>
    );
  }

  return (
    <div className="table-card">
      <table className="risk-table">
        <thead>
          <tr>
            <th>Purpose Code</th>
            <th>Name</th>
            <th>Legal Basis</th>
            <th>Version</th>
            <th>Status</th>
            <th>Actions</th>
          </tr>
        </thead>
        <tbody>
          {purposes.map((purpose) => (
            <tr key={purpose.id}>
              <td className="risk-code">{purpose.purpose_code}</td>
              <td>
                <div style={{ fontWeight: 600, color: 'var(--text-main)' }}>{purpose.name}</div>
                {purpose.description && (
                  <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '2px' }}>
                    {purpose.description.length > 70 ? `${purpose.description.substring(0, 70)}...` : purpose.description}
                  </div>
                )}
              </td>
              <td>
                <span className="type-badge" style={{ fontSize: '0.75rem' }}>
                  {getLegalBasisLabel(purpose.legal_basis)}
                </span>
              </td>
              <td>
                <span className="risk-code" style={{ fontSize: '0.8rem' }}>v{purpose.version}</span>
              </td>
              <td>
                <span className={`status-badge ${getStatusClass(purpose.status)}`}>
                  {getStatusLabel(purpose.status)}
                </span>
              </td>
              <td>
                <div className="action-buttons">
                  <button
                    type="button"
                    className="btn-icon"
                    title="View Purpose Details"
                    aria-label="View Purpose Details"
                    onClick={() => onView && onView(purpose)}
                  >
                    👁️
                  </button>

                  {canEdit && purpose.status !== 'ARCHIVED' && (
                    <button
                      type="button"
                      className="btn-icon"
                      title="Edit Purpose"
                      aria-label="Edit Purpose"
                      onClick={() => onEdit && onEdit(purpose)}
                      disabled={archivingId === purpose.id}
                    >
                      ✏️
                    </button>
                  )}

                  {canArchive && purpose.status !== 'ARCHIVED' && (
                    <button
                      type="button"
                      className="btn-icon"
                      title="Archive Purpose"
                      aria-label="Archive Purpose"
                      onClick={() => onArchive && onArchive(purpose)}
                      disabled={archivingId === purpose.id}
                    >
                      {archivingId === purpose.id ? '⏳' : '📁'}
                    </button>
                  )}
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
