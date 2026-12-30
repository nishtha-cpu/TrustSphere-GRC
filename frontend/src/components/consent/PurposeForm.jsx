import React, { useEffect, useState } from 'react';
import { LEGAL_BASIS_OPTIONS } from './purposeMeta';

const DATA_CATEGORY_OPTIONS = [
  'Identity & Identifiers',
  'Contact Details',
  'Financial & Billing',
  'Behavioral & Usage',
  'Device & Cookie Metadata',
  'Location Data',
  'Health / Sensitive Data',
];

const LEGAL_BASIS_DESCRIPTIONS = {
  CONSENT: 'Explicit, freely given, specific, informed, and unambiguous consent from the Data Principal (DPDP Sec. 6 / GDPR Art. 6(1)(a)).',
  CONTRACT: 'Processing strictly necessary to perform or enter into a contract requested by the data subject.',
  LEGAL_OBLIGATION: 'Required to comply with statutory, regulatory, or judicial obligations.',
  LEGITIMATE_INTEREST: 'Necessary for legitimate business interests provided fundamental rights are not overridden.',
  PUBLIC_TASK: 'Required for statutory public interest or official sovereign functions.',
  VITAL_INTERESTS: 'Emergency medical, safety, or life-preserving processing.',
};

const PURPOSE_CODE_REGEX = /^[A-Z0-9][A-Z0-9_-]{1,62}$/;

function parseInitialCategories(description = '') {
  const match = /\n\nData Categories:\s*([^\n]+)$/i.exec(description);
  if (!match) return { cleanDescription: description || '', categories: [] };
  const cleanDescription = description.slice(0, match.index).trimEnd();
  const categories = match[1]
    .split(',')
    .map((s) => s.trim())
    .filter((s) => DATA_CATEGORY_OPTIONS.includes(s));
  return { cleanDescription, categories };
}

export default function PurposeForm({ initialData, onClose, onSuccess, onSubmitForm }) {
  const isEditing = Boolean(initialData);

  const [formData, setFormData] = useState({
    purpose_code: '',
    name: '',
    description: '',
    legal_basis: 'CONSENT',
    version: 1,
    status: 'ACTIVE',
  });
  const [selectedCategories, setSelectedCategories] = useState([]);
  const [fieldErrors, setFieldErrors] = useState({});
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (initialData) {
      const parsed = parseInitialCategories(initialData.description || '');
      setFormData({
        purpose_code: initialData.purpose_code || '',
        name: initialData.name || '',
        description: parsed.cleanDescription,
        legal_basis: initialData.legal_basis || 'CONSENT',
        version: initialData.version || 1,
        status: initialData.status || 'ACTIVE',
      });
      setSelectedCategories(parsed.categories);
    } else {
      setFormData({
        purpose_code: '',
        name: '',
        description: '',
        legal_basis: 'CONSENT',
        version: 1,
        status: 'ACTIVE',
      });
      setSelectedCategories([]);
    }
    setFieldErrors({});
    setError(null);
  }, [initialData]);

  const validateField = (name, value) => {
    if (name === 'purpose_code' && !isEditing) {
      const normalized = String(value || '').trim().toUpperCase();
      if (!normalized) return 'Purpose code is required.';
      if (!PURPOSE_CODE_REGEX.test(normalized)) {
        return 'Use 2-63 uppercase letters, numbers, hyphens, or underscores (e.g. MKT-EMAIL-01).';
      }
    }
    if (name === 'name') {
      const trimmed = String(value || '').trim();
      if (!trimmed) return 'Purpose name is required.';
      if (trimmed.length < 3) return 'Purpose name must be at least 3 characters.';
    }
    if (name === 'version' && isEditing) {
      const num = Number(value);
      if (!Number.isInteger(num) || num < 1) return 'Version must be a positive whole number.';
    }
    return null;
  };

  const handleChange = (e) => {
    const { name, value } = e.target;
    const nextValue = name === 'purpose_code' ? value.toUpperCase() : value;
    setFormData((prev) => ({
      ...prev,
      [name]: nextValue,
    }));
    const msg = validateField(name, nextValue);
    setFieldErrors((prev) => ({ ...prev, [name]: msg }));
    if (error) setError(null);
  };

  const toggleCategory = (cat) => {
    setSelectedCategories((prev) =>
      prev.includes(cat) ? prev.filter((item) => item !== cat) : [...prev, cat]
    );
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (submitting) return;

    const errors = {};
    if (!isEditing) {
      const codeErr = validateField('purpose_code', formData.purpose_code);
      if (codeErr) errors.purpose_code = codeErr;
    }
    const nameErr = validateField('name', formData.name);
    if (nameErr) errors.name = nameErr;
    if (isEditing) {
      const verErr = validateField('version', formData.version);
      if (verErr) errors.version = verErr;
    }

    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      setError('Please fix the highlighted validation fields before submitting.');
      return;
    }

    try {
      setSubmitting(true);
      setError(null);

      const baseDescription = formData.description.trim();
      const combinedDescription =
        selectedCategories.length > 0
          ? `${baseDescription}${baseDescription ? '\n\n' : ''}Data Categories: ${selectedCategories.join(', ')}`
          : baseDescription;

      const payload = {
        name: formData.name.trim(),
        description: combinedDescription,
        legal_basis: formData.legal_basis,
        version: Number(formData.version),
        status: formData.status,
      };

      if (!isEditing) {
        payload.purpose_code = formData.purpose_code.trim().toUpperCase();
      }

      await onSubmitForm(payload, isEditing ? initialData.id : null);
      if (onSuccess) onSuccess();
    } catch (err) {
      setError(err.message || 'Failed to save processing purpose');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="purpose-form-modal-title">
      <div className="modal-card modal-card-lg" style={{ maxWidth: '720px' }}>
        <div className="modal-header" style={{ paddingBottom: '0.85rem', borderBottom: '1px solid var(--border-color)' }}>
          <div>
            <h2 id="purpose-form-modal-title" className="modal-title" style={{ marginBottom: '0.2rem' }}>
              {isEditing ? 'Edit Consent Purpose' : 'Create Processing Purpose'}
            </h2>
            <p className="modal-subtitle" style={{ margin: 0, fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
              Define lawful basis, purpose versioning, and personal data categories processed under this purpose.
            </p>
          </div>
          <button
            type="button"
            className="btn-secondary"
            onClick={onClose}
            aria-label="Close modal"
            style={{ padding: '0.35rem 0.65rem', minHeight: 'auto' }}
          >
            &times;
          </button>
        </div>

        {error && (
          <div className="alert-error" role="alert" style={{ marginTop: '0.85rem' }}>
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="purpose-form-structured" noValidate={false}>
          {/* Section 1: Identity & Lawful Basis */}
          <div className="form-section-box">
            <div className="form-section-heading">1. Identity &amp; Lawful Basis</div>

            <div className="form-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))' }}>
              <div className="form-group">
                <label className="form-label" htmlFor="purpose-code-input">
                  Purpose Code <span className="required-star" aria-hidden="true">*</span>
                </label>
                {/* Keep input order: nth(0) = purpose_code */}
                <input
                  id="purpose-code-input"
                  type="text"
                  name="purpose_code"
                  className={`form-control ${fieldErrors.purpose_code ? 'input-invalid' : ''}`}
                  value={formData.purpose_code}
                  onChange={handleChange}
                  disabled={isEditing}
                  required
                  placeholder="e.g. MKT-EMAIL-01"
                  aria-describedby="purpose-code-help"
                  style={{ fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', fontWeight: 600 }}
                />
                <span id="purpose-code-help" className="field-helper-text">
                  {isEditing ? 'Immutable identifier assigned at creation.' : 'Unique uppercase code (letters, numbers, hyphen, underscore).'}
                </span>
                {fieldErrors.purpose_code && <span className="field-error-text">{fieldErrors.purpose_code}</span>}
              </div>

              <div className="form-group">
                <label className="form-label" htmlFor="purpose-name-input">
                  Purpose Name <span className="required-star" aria-hidden="true">*</span>
                </label>
                {/* Keep input order: nth(1) = name */}
                <input
                  id="purpose-name-input"
                  type="text"
                  name="name"
                  className={`form-control ${fieldErrors.name ? 'input-invalid' : ''}`}
                  value={formData.name}
                  onChange={handleChange}
                  required
                  placeholder="e.g. Email Newsletter & Product Updates"
                  aria-describedby="purpose-name-help"
                />
                <span id="purpose-name-help" className="field-helper-text">
                  Clear human-readable title displayed in consent notices &amp; preference center.
                </span>
                {fieldErrors.name && <span className="field-error-text">{fieldErrors.name}</span>}
              </div>
            </div>

            <div className="form-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', marginTop: '0.75rem' }}>
              <div className="form-group">
                <label className="form-label" htmlFor="purpose-legal-basis-select">
                  Legal Basis <span className="required-star" aria-hidden="true">*</span>
                </label>
                {/* Keep select order: nth(0) = legal_basis */}
                <select
                  id="purpose-legal-basis-select"
                  name="legal_basis"
                  className="form-control"
                  value={formData.legal_basis}
                  onChange={handleChange}
                  required
                  aria-describedby="legal-basis-help"
                >
                  {LEGAL_BASIS_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
                <span id="legal-basis-help" className="field-helper-text">
                  {LEGAL_BASIS_DESCRIPTIONS[formData.legal_basis] || 'Statutory basis authorizing processing.'}
                </span>
              </div>

              <div className="form-group">
                <label className="form-label" htmlFor="purpose-status-select">
                  Lifecycle Status
                </label>
                {/* Keep select order: nth(1) = status */}
                <select
                  id="purpose-status-select"
                  name="status"
                  className="form-control"
                  value={formData.status}
                  onChange={handleChange}
                  aria-describedby="purpose-status-help"
                >
                  <option value="ACTIVE">Active (Available for Consent Collection)</option>
                  <option value="INACTIVE">Inactive (Draft / Hidden from Notices)</option>
                  <option value="ARCHIVED">Archived (Retired Purpose)</option>
                </select>
                <span id="purpose-status-help" className="field-helper-text">
                  Only Active purposes can receive new user consent grants.
                </span>
              </div>
            </div>
          </div>

          {/* Section 2: Versioning & Data Categories */}
          <div className="form-section-box">
            <div className="form-section-heading">2. Versioning &amp; Data Categories</div>

            <div className="form-group" style={{ marginBottom: '0.85rem' }}>
              <span className="form-label" style={{ display: 'block', marginBottom: '0.35rem' }}>
                Personal Data Categories Processed (Optional Tags)
              </span>
              <div className="category-chip-group" role="group" aria-label="Personal Data Categories">
                {DATA_CATEGORY_OPTIONS.map((cat) => {
                  const selected = selectedCategories.includes(cat);
                  return (
                    <button
                      key={cat}
                      type="button"
                      className={`category-chip ${selected ? 'active' : ''}`}
                      onClick={() => toggleCategory(cat)}
                      aria-pressed={selected}
                    >
                      {selected ? '✓ ' : '+ '}
                      {cat}
                    </button>
                  );
                })}
              </div>
              <span className="field-helper-text">
                Select categories to automatically document data scope for DPDP/GDPR notice transparency.
              </span>
            </div>

            {isEditing && (
              <div className="form-group" style={{ maxWidth: '220px', marginBottom: '0.85rem' }}>
                <label className="form-label" htmlFor="purpose-version-input">
                  Version Number
                </label>
                {/* input.nth(2) only rendered in edit mode; create mode keeps 2 inputs */}
                <input
                  id="purpose-version-input"
                  type="number"
                  min="1"
                  name="version"
                  className={`form-control ${fieldErrors.version ? 'input-invalid' : ''}`}
                  value={formData.version}
                  onChange={handleChange}
                  required
                  aria-describedby="purpose-version-help"
                />
                <span id="purpose-version-help" className="field-helper-text">
                  Backend increments version automatically when notice semantics update.
                </span>
                {fieldErrors.version && <span className="field-error-text">{fieldErrors.version}</span>}
              </div>
            )}

            <div className="form-group">
              <label className="form-label" htmlFor="purpose-description-input">
                Processing Description &amp; Scope
              </label>
              <textarea
                id="purpose-description-input"
                name="description"
                className="form-control"
                value={formData.description}
                onChange={handleChange}
                rows="3"
                placeholder="Explain why personal data is collected, processing operations, and retention expectations..."
                aria-describedby="purpose-desc-help"
              />
              <span id="purpose-desc-help" className="field-helper-text">
                Shown to data principals and auditors in consent transparency views.
              </span>
            </div>
          </div>

          <div className="modal-actions" style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.75rem', marginTop: '1rem' }}>
            <button
              type="button"
              className="btn-secondary"
              onClick={onClose}
              disabled={submitting}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="btn-primary"
              disabled={submitting}
            >
              {submitting ? 'Saving...' : isEditing ? 'Save Changes' : 'Create Purpose'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
