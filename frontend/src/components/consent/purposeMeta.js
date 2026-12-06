export const LEGAL_BASIS_OPTIONS = [
  { value: 'CONSENT', label: 'Consent (Art. 6(1)(a))' },
  { value: 'CONTRACT', label: 'Contract (Art. 6(1)(b))' },
  { value: 'LEGAL_OBLIGATION', label: 'Legal Obligation (Art. 6(1)(c))' },
  { value: 'VITAL_INTERESTS', label: 'Vital Interests (Art. 6(1)(d))' },
  { value: 'PUBLIC_TASK', label: 'Public Task (Art. 6(1)(e))' },
  { value: 'LEGITIMATE_INTERESTS', label: 'Legitimate Interests (Art. 6(1)(f))' }
];

const LEGAL_BASIS_LABELS = Object.fromEntries(
  LEGAL_BASIS_OPTIONS.map((opt) => [opt.value, opt.label])
);

const STATUS_META = {
  ACTIVE: { label: 'Active', className: 'status-closed' },
  INACTIVE: { label: 'Inactive', className: 'status-planned' },
  ARCHIVED: { label: 'Archived', className: 'status-cancelled' }
};

export function getLegalBasisLabel(legalBasis) {
  return LEGAL_BASIS_LABELS[legalBasis] || legalBasis || '—';
}

export function getStatusLabel(status) {
  return STATUS_META[status]?.label || status || '—';
}

export function getStatusClass(status) {
  return STATUS_META[status]?.className || 'status-planned';
}
