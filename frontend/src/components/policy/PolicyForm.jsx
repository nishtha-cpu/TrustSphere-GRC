import React, { useEffect, useState } from 'react';
import { getUsers } from '../../services/auditService';
import { useAuth } from '../../context/AuthContext';

export default function PolicyForm({ initialData, onClose, onSuccess, onSubmitForm }) {
  const { user } = useAuth();
  const isEditing = Boolean(initialData);
  const defaultOwnerId = user?.userId || user?.id || '';

  const [formData, setFormData] = useState({
    policy_code: '',
    title: '',
    description: '',
    policy_type: 'PRIVACY',
    owner_id: defaultOwnerId ? String(defaultOwnerId) : '',
    status: 'DRAFT',
    review_date: '',
    effective_date: '',
    expiry_date: '',
  });
  const [users, setUsers] = useState([]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    async function loadUsers() {
      try {
        const uList = await getUsers();
        setUsers(uList || []);
        if (!initialData && (!formData.owner_id || formData.owner_id === '') && uList && uList.length > 0) {
          setFormData((prev) => ({ ...prev, owner_id: String(defaultOwnerId || uList[0].id) }));
        }
      } catch {
        // Fallback handled in render
      }
    }
    loadUsers();
  }, [initialData, defaultOwnerId]);

  useEffect(() => {
    if (initialData) {
      setFormData({
        policy_code: initialData.policy_code || '',
        title: initialData.title || '',
        description: initialData.description || '',
        policy_type: initialData.policy_type || 'PRIVACY',
        owner_id: initialData.owner_id ? String(initialData.owner_id) : (defaultOwnerId ? String(defaultOwnerId) : ''),
        status: initialData.status || 'DRAFT',
        review_date: initialData.review_date ? String(initialData.review_date).split('T')[0] : '',
        effective_date: initialData.effective_date ? String(initialData.effective_date).split('T')[0] : '',
        expiry_date: initialData.expiry_date ? String(initialData.expiry_date).split('T')[0] : '',
      });
    }
  }, [initialData, defaultOwnerId]);

  const handleChange = (e) => {
    const { name, value } = e.target;
    setFormData((prev) => ({ ...prev, [name]: value }));
    if (error) setError(null);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (submitting) return;
    if (!formData.policy_code.trim() || !formData.title.trim()) {
      setError('Policy code and title are required.');
      return;
    }

    try {
      setSubmitting(true);
      setError(null);
      const payload = {
        ...formData,
        policy_code: formData.policy_code.trim().toUpperCase(),
        title: formData.title.trim(),
        owner_id: Number(formData.owner_id || defaultOwnerId || 1),
        review_date: formData.review_date || null,
        effective_date: formData.effective_date || null,
        expiry_date: formData.expiry_date || null,
      };
      await onSubmitForm(payload, isEditing ? initialData.id : null);
      if (onSuccess) onSuccess();
    } catch (err) {
      setError(err.message || 'Failed to save policy');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="policy-form-title">
      <div className="modal-card modal-card-lg" style={{ maxWidth: '680px' }}>
        <div className="modal-header">
          <h2 id="policy-form-title" className="modal-title">
            {isEditing ? 'Edit Governance Policy' : 'Create Governance Policy'}
          </h2>
          <button type="button" className="btn-secondary" onClick={onClose} style={{ padding: '0.35rem 0.65rem' }}>
            &times;
          </button>
        </div>

        {error && <div className="alert-error" role="alert">{error}</div>}

        <form onSubmit={handleSubmit}>
          <div className="form-section-box">
            <div className="form-section-heading">Policy Identity &amp; Ownership</div>
            <div className="form-grid">
              <div className="form-group">
                <label className="form-label" htmlFor="policy_code">
                  Policy Code <span className="required-star">*</span>
                </label>
                <input
                  id="policy_code"
                  type="text"
                  name="policy_code"
                  className="form-control"
                  value={formData.policy_code}
                  onChange={handleChange}
                  disabled={isEditing}
                  required
                  placeholder="e.g. POL-PRIV-001"
                />
              </div>

              <div className="form-group">
                <label className="form-label" htmlFor="policy_type">Policy Domain</label>
                <select
                  id="policy_type"
                  name="policy_type"
                  className="form-control"
                  value={formData.policy_type}
                  onChange={handleChange}
                >
                  <option value="PRIVACY">Privacy</option>
                  <option value="INFORMATION_SECURITY">Information Security</option>
                  <option value="ACCESS_CONTROL">Access Control</option>
                  <option value="DATA_RETENTION">Data Retention</option>
                  <option value="INCIDENT_RESPONSE">Incident Response</option>
                  <option value="BUSINESS_CONTINUITY">Business Continuity</option>
                  <option value="ACCEPTABLE_USE">Acceptable Use</option>
                  <option value="THIRD_PARTY">Third Party</option>
                  <option value="OTHER">Other</option>
                </select>
              </div>
            </div>

            <div className="form-group" style={{ marginTop: '0.75rem' }}>
              <label className="form-label" htmlFor="policy_title">
                Policy Title <span className="required-star">*</span>
              </label>
              <input
                id="policy_title"
                type="text"
                name="title"
                className="form-control"
                value={formData.title}
                onChange={handleChange}
                required
                placeholder="e.g. Enterprise Personal Data Protection & Consent Policy"
              />
            </div>

            <div className="form-grid" style={{ marginTop: '0.75rem' }}>
              <div className="form-group">
                <label className="form-label" htmlFor="policy_owner">Policy Owner</label>
                {users.length > 0 ? (
                  <select
                    id="policy_owner"
                    name="owner_id"
                    className="form-control"
                    value={formData.owner_id}
                    onChange={handleChange}
                    required
                  >
                    {users.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.name} ({u.email})
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    id="policy_owner"
                    type="number"
                    name="owner_id"
                    className="form-control"
                    value={formData.owner_id}
                    onChange={handleChange}
                    required
                  />
                )}
              </div>

              <div className="form-group">
                <label className="form-label" htmlFor="policy_status">Status</label>
                <select
                  id="policy_status"
                  name="status"
                  className="form-control"
                  value={formData.status}
                  onChange={handleChange}
                >
                  <option value="DRAFT">Draft</option>
                  <option value="SUBMITTED_FOR_REVIEW">Submitted for Review</option>
                  <option value="UNDER_REVIEW">Under Review</option>
                  <option value="APPROVED">Approved</option>
                  <option value="REJECTED">Rejected</option>
                  <option value="PUBLISHED">Published</option>
                  <option value="ARCHIVED">Archived</option>
                </select>
              </div>
            </div>
          </div>

          <div className="form-section-box">
            <div className="form-section-heading">Review Schedule &amp; Scope</div>
            <div className="form-grid">
              <div className="form-group">
                <label className="form-label" htmlFor="review_date">Next Review Date</label>
                <input
                  id="review_date"
                  type="date"
                  name="review_date"
                  className="form-control"
                  value={formData.review_date}
                  onChange={handleChange}
                />
              </div>
              <div className="form-group">
                <label className="form-label" htmlFor="effective_date">Effective Date</label>
                <input
                  id="effective_date"
                  type="date"
                  name="effective_date"
                  className="form-control"
                  value={formData.effective_date}
                  onChange={handleChange}
                />
              </div>
              <div className="form-group">
                <label className="form-label" htmlFor="expiry_date">Expiry Date</label>
                <input
                  id="expiry_date"
                  type="date"
                  name="expiry_date"
                  className="form-control"
                  value={formData.expiry_date}
                  onChange={handleChange}
                />
              </div>
            </div>

            <div className="form-group" style={{ marginTop: '0.75rem' }}>
              <label className="form-label" htmlFor="policy_description">Executive Summary / Scope</label>
              <textarea
                id="policy_description"
                name="description"
                className="form-control"
                rows="3"
                value={formData.description}
                onChange={handleChange}
                placeholder="Describe policy scope, applicability, and regulatory alignment..."
              />
            </div>
          </div>

          <div className="modal-actions" style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.75rem' }}>
            <button type="button" className="btn-secondary" onClick={onClose} disabled={submitting}>
              Cancel
            </button>
            <button type="submit" className="btn-primary" disabled={submitting}>
              {submitting ? 'Saving...' : isEditing ? 'Save Changes' : 'Create Policy'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
