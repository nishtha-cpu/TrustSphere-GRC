import React from 'react';
import { getLegalBasisLabel, getStatusClass, getStatusLabel } from './purposeMeta';

export default function PurposeDetailsModal({ purpose, onClose }) {
  if (!purpose) return null;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-card"
        style={{ maxWidth: '600px' }}
        role="dialog"
        aria-modal="true"
        aria-labelledby="purpose-details-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <h2 id="purpose-details-title" className="modal-title">
            Purpose Details
          </h2>
          <button
            type="button"
            className="btn-close"
            onClick={onClose}
            aria-label="Close"
          >
            &times;
          </button>
        </div>

        <div className="modal-body">
          <div className="detail-list" style={{ marginBottom: '1.25rem' }}>
            <div className="detail-item">
              <span className="detail-label">Purpose Code</span>
              <span className="detail-value risk-code">{purpose.purpose_code || '—'}</span>
            </div>

            <div className="detail-item">
              <span className="detail-label">Purpose Name</span>
              <span className="detail-value" style={{ fontWeight: 600 }}>
                {purpose.name || '—'}
              </span>
            </div>

            <div className="detail-item">
              <span className="detail-label">Legal Basis</span>
              <span className="detail-value">
                <span className="type-badge" style={{ fontSize: '0.75rem' }}>
                  {getLegalBasisLabel(purpose.legal_basis)}
                </span>
              </span>
            </div>

            <div className="detail-item">
              <span className="detail-label">Version</span>
              <span className="detail-value risk-code">
                {purpose.version !== undefined && purpose.version !== null && purpose.version !== ''
                  ? `v${purpose.version}`
                  : '—'}
              </span>
            </div>

            <div className="detail-item">
              <span className="detail-label">Status</span>
              <span className="detail-value">
                <span className={`status-badge ${getStatusClass(purpose.status)}`}>
                  {getStatusLabel(purpose.status)}
                </span>
              </span>
            </div>
          </div>

          <div className="detail-block">
            <div>
              <div className="sub-label">Description &amp; Data Types</div>
              <div className="detail-text">
                {purpose.description && purpose.description.trim()
                  ? purpose.description
                  : 'No description or data types specified.'}
              </div>
            </div>
          </div>
        </div>

        <div
          className="modal-footer"
          style={{ marginTop: '1.5rem', display: 'flex', justifyContent: 'flex-end' }}
        >
          <button type="button" className="btn-secondary" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
