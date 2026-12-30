import React, { useEffect, useState } from 'react';
import { useAuth } from '../../context/AuthContext';

export default function PolicyVersionForm({ policyId, onClose, onSuccess, onSubmitForm }) {
  const { user } = useAuth();
  const defaultAuthorId = user?.userId || user?.id || '';

  const [formData, setFormData] = useState({
    version_number: '1',
    version_label: 'v1.0',
    content: '',
    change_summary: '',
    created_by: defaultAuthorId ? String(defaultAuthorId) : '',
  });
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    setFormData((prev) => ({
      ...prev,
      created_by: prev.created_by || (defaultAuthorId ? String(defaultAuthorId) : ''),
    }));
  }, [defaultAuthorId]);

  const handleChange = (e) => {
    const { name, value } = e.target;
    setFormData((prev) => ({ ...prev, [name]: value }));
    if (error) setError(null);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (submitting) return;
    if (!formData.version_number.trim() || !formData.content.trim()) {
      setError('Version number and content are required.');
      return;
    }

    try {
      setSubmitting(true);
      setError(null);
      const payload = {
        version_number: Number(formData.version_number),
        version_label: formData.version_label.trim() || `v${formData.version_number}.0`,
        content: formData.content.trim(),
        change_summary: formData.change_summary.trim() || 'Initial draft version',
        ...(formData.created_by ? { created_by: Number(formData.created_by) } : {}),
      };
      await onSubmitForm(policyId, payload);
      if (onSuccess) onSuccess();
    } catch (err) {
      setError(err.message || 'Failed to create policy version');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="policy-version-form-title">
      <div className="modal-card" style={{ maxWidth: '600px' }}>
        <div className="modal-header">
          <h2 id="policy-version-form-title" className="modal-title">Create New Policy Version</h2>
          <button type="button" className="btn-secondary" onClick={onClose} style={{ padding: '0.35rem 0.65rem' }}>
            &times;
          </button>
        </div>

        {error && <div className="alert-error" role="alert">{error}</div>}

        <form onSubmit={handleSubmit}>
          <div className="form-grid">
            <div className="form-group">
              <label className="form-label" htmlFor="pv_version_number">
                Version Number <span className="required-star">*</span>
              </label>
              <input
                id="pv_version_number"
                type="number"
                min="1"
                step="1"
                name="version_number"
                className="form-control"
                value={formData.version_number}
                onChange={handleChange}
                required
                placeholder="e.g. 2"
              />
            </div>

            <div className="form-group">
              <label className="form-label" htmlFor="pv_version_label">Version Title / Label</label>
              <input
                id="pv_version_label"
                type="text"
                name="version_label"
                className="form-control"
                value={formData.version_label}
                onChange={handleChange}
                placeholder="e.g. Annual DPDP Update"
              />
            </div>
          </div>

          <div className="form-group" style={{ marginTop: '0.75rem' }}>
            <label className="form-label" htmlFor="pv_change_summary">Change Summary</label>
            <input
              id="pv_change_summary"
              type="text"
              name="change_summary"
              className="form-control"
              value={formData.change_summary}
              onChange={handleChange}
              placeholder="Summary of policy revisions made in this version"
            />
          </div>

          <div className="form-group" style={{ marginTop: '0.75rem' }}>
            <label className="form-label" htmlFor="pv_content">
              Policy Text / Clauses <span className="required-star">*</span>
            </label>
            <textarea
              id="pv_content"
              name="content"
              className="form-control"
              rows="6"
              value={formData.content}
              onChange={handleChange}
              required
              placeholder="Enter policy clauses, obligations, and effective terms..."
            />
          </div>

          <div className="modal-actions" style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.75rem', marginTop: '1rem' }}>
            <button type="button" className="btn-secondary" onClick={onClose} disabled={submitting}>
              Cancel
            </button>
            <button type="submit" className="btn-primary" disabled={submitting}>
              {submitting ? 'Creating...' : 'Create Version'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
