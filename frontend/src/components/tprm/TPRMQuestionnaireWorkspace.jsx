import React, { useEffect, useMemo, useState } from 'react';
import {
  getQuestionnaireAssessmentById,
  shareAssessment,
  saveVendorResponses,
  submitVendorAssessment,
  startEvaluatorReview,
  saveEvaluatorRatings,
  finalizeAssessment,
  uploadQuestionEvidence,
  downloadQuestionEvidence,
  deleteQuestionEvidence,
} from '../../services/tprmService';

const WORKFLOW_STEPS = [
  { key: 'DRAFT', label: '1. Draft Created' },
  { key: 'SHARED_WITH_VENDOR', label: '2. Shared with Vendor' },
  { key: 'IN_PROGRESS', label: '3. Vendor Filling' },
  { key: 'SUBMITTED', label: '4. Submitted' },
  { key: 'IN_REVIEW', label: '5. Evaluator Review' },
  { key: 'FINALIZED', label: '6. Finalized' },
];

function getStepState(stepKey, status) {
  const order = ['DRAFT', 'SHARED_WITH_VENDOR', 'IN_PROGRESS', 'SUBMITTED', 'IN_REVIEW', 'FINALIZED'];
  const effectiveStatus = status === 'REJECTED' ? 'IN_PROGRESS' : status === 'APPROVED' ? 'IN_REVIEW' : status;
  const curIdx = order.indexOf(effectiveStatus);
  const sIdx = order.indexOf(stepKey);
  if (sIdx < curIdx) return 'done';
  if (sIdx === curIdx) return 'active';
  return '';
}

function formatBytes(bytes) {
  if (!bytes) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export default function TPRMQuestionnaireWorkspace({ assessmentId, onBack }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [feedback, setFeedback] = useState(null);

  // Navigation & Filters
  const [selectedSectionId, setSelectedSectionId] = useState('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [onlyUnanswered, setOnlyUnanswered] = useState(false);

  // Local editable drafts (keyed by question_id)
  const [vendorDrafts, setVendorDrafts] = useState({});
  const [evalDrafts, setEvalDrafts] = useState({});
  const [introMeta, setIntroMeta] = useState({});
  const [evalMeta, setEvalMeta] = useState({ data_sensitivity: '', evaluator_conclusion: '' });

  // Busy flags & Modals
  const [savingDraft, setSavingDraft] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [confirmSubmitModal, setConfirmSubmitModal] = useState(false);
  const [showFinalizeModal, setShowFinalizeModal] = useState(false);
  const [finalizeForm, setFinalizeForm] = useState({
    decision: 'FINALIZED',
    overall_risk_outcome: 'Medium',
    data_sensitivity: '',
    evaluator_conclusion: '',
  });
  const [uploadingQId, setUploadingQId] = useState(null);
  const [showHistory, setShowHistory] = useState(false);

  const loadWorkspace = async (preserveDrafts = false) => {
    try {
      setLoading(!preserveDrafts);
      setError(null);
      const res = await getQuestionnaireAssessmentById(assessmentId);
      setData(res);

      if (!preserveDrafts) {
        const vDraft = {};
        const eDraft = {};
        for (const item of res.items || []) {
          vDraft[item.question_id] = {
            vendor_status: item.vendor_status || '',
            vendor_response: item.vendor_response || '',
          };
          eDraft[item.question_id] = {
            evaluator_risk_rating: item.evaluator_risk_rating || '',
            evaluator_conclusion: item.evaluator_conclusion || '',
          };
        }
        setVendorDrafts(vDraft);
        setEvalDrafts(eDraft);
        setIntroMeta({
          vendor_address: res.assessment.vendor_address || '',
          application_name: res.assessment.application_name || '',
          scope_of_work: res.assessment.scope_of_work || '',
          contract_period: res.assessment.contract_period || '',
          vendor_respondent_name: res.assessment.vendor_respondent_name || '',
          vendor_respondent_email: res.assessment.vendor_respondent_email || '',
        });
        setEvalMeta({
          data_sensitivity: res.assessment.data_sensitivity || '',
          evaluator_conclusion: res.assessment.evaluator_conclusion || '',
        });
        setFinalizeForm({
          decision: 'FINALIZED',
          overall_risk_outcome: res.assessment.overall_risk_outcome || 'Medium',
          data_sensitivity: res.assessment.data_sensitivity || 'MEDIUM_RISK',
          evaluator_conclusion: res.assessment.evaluator_conclusion || '',
        });
      }
    } catch (err) {
      setError(err.message || 'Failed to load assessment workspace');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (assessmentId) loadWorkspace();
  }, [assessmentId]);

  const sections = data?.sections || [];
  const items = data?.items || [];
  const assessment = data?.assessment;
  const version = data?.version;
  const permissions = data?.permissions || {};

  const filteredItems = useMemo(() => {
    return items.filter((item) => {
      if (selectedSectionId !== 'ALL' && Number(item.section_id) !== Number(selectedSectionId)) {
        return false;
      }
      if (onlyUnanswered) {
        const draftStatus = vendorDrafts[item.question_id]?.vendor_status || item.vendor_status;
        if (draftStatus) return false;
      }
      if (searchQuery.trim()) {
        const s = searchQuery.toLowerCase();
        const matchQ =
          String(item.question_number).includes(s) ||
          (item.question_text || '').toLowerCase().includes(s) ||
          (item.evidence_expected || '').toLowerCase().includes(s);
        if (!matchQ) return false;
      }
      return true;
    });
  }, [items, selectedSectionId, onlyUnanswered, searchQuery, vendorDrafts]);

  const localAnsweredCount = useMemo(() => {
    return items.filter((it) => Boolean(vendorDrafts[it.question_id]?.vendor_status)).length;
  }, [items, vendorDrafts]);

  const localProgressPct = items.length > 0 ? Math.round((localAnsweredCount / items.length) * 100) : 0;

  const updateVendorField = (qId, field, value) => {
    setVendorDrafts((prev) => ({
      ...prev,
      [qId]: { ...(prev[qId] || { vendor_status: '', vendor_response: '' }), [field]: value },
    }));
  };

  const updateEvalField = (qId, field, value) => {
    setEvalDrafts((prev) => ({
      ...prev,
      [qId]: { ...(prev[qId] || { evaluator_risk_rating: '', evaluator_conclusion: '' }), [field]: value },
    }));
  };

  const handleSaveVendorDraft = async (silent = false) => {
    try {
      setSavingDraft(true);
      setError(null);
      const responses = items
        .map((it) => {
          const d = vendorDrafts[it.question_id];
          if (!d) return null;
          if (!d.vendor_status && !d.vendor_response && !it.vendor_status && !it.vendor_response) return null;
          return {
            question_id: it.question_id,
            vendor_status: d.vendor_status || null,
            vendor_response: d.vendor_response || '',
          };
        })
        .filter(Boolean);

      await saveVendorResponses(assessmentId, { ...introMeta, responses });
      if (!silent) {
        setFeedback(`Draft saved (${localAnsweredCount}/${items.length} questions answered).`);
      }
      await loadWorkspace();
    } catch (err) {
      setError(err.message || 'Failed to save draft');
    } finally {
      setSavingDraft(false);
    }
  };

  const handleSubmitAssessment = async () => {
    try {
      setSubmitting(true);
      setError(null);
      // Save latest unsaved local changes before submitting
      const responses = items
        .map((it) => {
          const d = vendorDrafts[it.question_id];
          if (!d || (!d.vendor_status && !d.vendor_response)) return null;
          return {
            question_id: it.question_id,
            vendor_status: d.vendor_status || null,
            vendor_response: d.vendor_response || '',
          };
        })
        .filter(Boolean);
      if (responses.length > 0) {
        await saveVendorResponses(assessmentId, { ...introMeta, responses });
      }
      await submitVendorAssessment(assessmentId);
      setConfirmSubmitModal(false);
      setFeedback('Assessment submitted successfully to PrayogBharti evaluators.');
      await loadWorkspace();
    } catch (err) {
      setConfirmSubmitModal(false);
      setError(err.message || 'Submission failed');
    } finally {
      setSubmitting(false);
    }
  };

  const handleShareAssessment = async () => {
    try {
      setError(null);
      await shareAssessment(assessmentId, {});
      setFeedback('Questionnaire shared with assigned vendor respondent.');
      await loadWorkspace();
    } catch (err) {
      setError(err.message || 'Failed to share assessment');
    }
  };

  const handleStartReview = async () => {
    try {
      setError(null);
      await startEvaluatorReview(assessmentId);
      setFeedback('Assessment status transitioned to In Review.');
      await loadWorkspace();
    } catch (err) {
      setError(err.message || 'Failed to start review');
    }
  };

  const handleSaveEvaluation = async () => {
    try {
      setSavingDraft(true);
      setError(null);
      const evaluations = items
        .map((it) => {
          const d = evalDrafts[it.question_id];
          if (!d) return null;
          if (!d.evaluator_risk_rating && !d.evaluator_conclusion && !it.evaluator_risk_rating && !it.evaluator_conclusion) {
            return null;
          }
          return {
            question_id: it.question_id,
            evaluator_risk_rating: d.evaluator_risk_rating || null,
            evaluator_conclusion: d.evaluator_conclusion || '',
          };
        })
        .filter(Boolean);

      await saveEvaluatorRatings(assessmentId, {
        ...evalMeta,
        evaluations,
      });
      setFeedback('Evaluator risk ratings and conclusions saved.');
      await loadWorkspace();
    } catch (err) {
      setError(err.message || 'Failed to save evaluation');
    } finally {
      setSavingDraft(false);
    }
  };

  const handleFinalizeSubmit = async (e) => {
    e.preventDefault();
    try {
      setSubmitting(true);
      setError(null);
      await finalizeAssessment(assessmentId, finalizeForm);
      setShowFinalizeModal(false);
      setFeedback(
        finalizeForm.decision === 'FINALIZED'
          ? `Assessment finalized with overall risk outcome: ${finalizeForm.overall_risk_outcome}`
          : 'Assessment returned to vendor for clarification.'
      );
      await loadWorkspace();
    } catch (err) {
      setError(err.message || 'Failed to finalize assessment');
    } finally {
      setSubmitting(false);
    }
  };

  const handleEvidenceUpload = async (questionId, file) => {
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) {
      setError('Evidence file exceeds maximum allowed size of 10 MB.');
      return;
    }
    try {
      setUploadingQId(questionId);
      setError(null);
      await uploadQuestionEvidence(assessmentId, questionId, file);
      setFeedback(`Uploaded evidence "${file.name}".`);
      await loadWorkspace(true);
    } catch (err) {
      setError(err.message || 'Evidence upload failed');
    } finally {
      setUploadingQId(null);
    }
  };

  const handleDeleteEvidence = async (evidenceId) => {
    if (!window.confirm('Remove this evidence file attachment?')) return;
    try {
      setError(null);
      await deleteQuestionEvidence(assessmentId, evidenceId);
      setFeedback('Evidence attachment removed.');
      await loadWorkspace(true);
    } catch (err) {
      setError(err.message || 'Failed to remove evidence');
    }
  };

  if (loading && !data) {
    return (
      <div className="tprm-panel">
        <p className="state-message">Loading PrayogBharti TPRM V2.0 Questionnaire Workspace...</p>
      </div>
    );
  }

  return (
    <div data-testid="tprm-questionnaire-workspace">
      {/* Top Action Header */}
      <div className="page-header" style={{ marginBottom: '1rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.85rem', flexWrap: 'wrap' }}>
          <button type="button" className="btn-secondary" onClick={onBack}>
            &larr; Back to TPRM
          </button>
          <div>
            <h1 className="page-title" style={{ marginBottom: '0.15rem' }}>
              {assessment?.assessment_number}: {assessment?.vendor_name}
            </h1>
            <p className="page-subtitle" style={{ margin: 0 }}>
              {assessment?.application_name} &bull; {version?.title} (v{version?.version_label})
              {version?.classification ? ` • ${version.classification}` : ''}
            </p>
          </div>
        </div>

        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
          {permissions.is_evaluator && assessment?.status === 'DRAFT' && (
            <button type="button" className="btn-primary" onClick={handleShareAssessment}>
              Share with Vendor
            </button>
          )}
          {permissions.can_edit_vendor_responses && (
            <>
              <button
                type="button"
                className="btn-secondary"
                disabled={savingDraft}
                onClick={() => handleSaveVendorDraft(false)}
              >
                {savingDraft ? 'Saving...' : 'Save Draft'}
              </button>
              <button
                type="button"
                className="btn-primary"
                disabled={submitting}
                onClick={() => setConfirmSubmitModal(true)}
              >
                Submit Assessment
              </button>
            </>
          )}
          {permissions.is_evaluator && assessment?.status === 'SUBMITTED' && (
            <button type="button" className="btn-secondary" onClick={handleStartReview}>
              Start Evaluator Review
            </button>
          )}
          {permissions.can_edit_evaluator_fields && (
            <>
              <button type="button" className="btn-secondary" disabled={savingDraft} onClick={handleSaveEvaluation}>
                {savingDraft ? 'Saving...' : 'Save Risk Ratings'}
              </button>
              <button type="button" className="btn-primary" onClick={() => setShowFinalizeModal(true)}>
                Finalize Outcome
              </button>
            </>
          )}
        </div>
      </div>

      {feedback && (
        <div className="alert" style={{ background: 'rgba(34, 197, 94, 0.16)', border: '1px solid rgba(34, 197, 94, 0.4)', color: '#86efac', marginBottom: '0.9rem' }}>
          {feedback}
        </div>
      )}
      {error && (
        <div className="alert-error" role="alert" style={{ marginBottom: '0.9rem' }}>
          {error}
        </div>
      )}

      {/* Progress & Stepper Summary */}
      {assessment && (
        <div className="tprm-panel">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem' }}>
            <div>
              <strong>Completion Progress:</strong> {localAnsweredCount} / {items.length} Questions ({localProgressPct}%)
              {' '}&bull; <strong>Evidence Uploaded:</strong> {assessment.evidence_count || 0} file(s)
              {' '}&bull; <strong>Evaluated Ratings:</strong> {assessment.rated_count || 0} / {items.length}
            </div>
            <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
              <span className="tprm-chip">Status: {assessment.status}</span>
              {assessment.overall_risk_outcome && (
                <span className="tprm-chip" style={{ background: 'rgba(239, 68, 68, 0.25)', color: '#fecaca' }}>
                  Outcome: {assessment.overall_risk_outcome}
                </span>
              )}
              <button
                type="button"
                className="btn-secondary"
                style={{ padding: '0.25rem 0.65rem', fontSize: '0.75rem' }}
                onClick={() => setShowHistory((p) => !p)}
              >
                {showHistory ? 'Hide Audit Log' : `Audit History (${data?.history?.length || 0})`}
              </button>
            </div>
          </div>

          <div className="tprm-progress-track">
            <div className="tprm-progress-fill" style={{ width: `${localProgressPct}%` }} />
          </div>

          <div className="tprm-stepper" data-testid="tprm-workflow-stepper">
            {WORKFLOW_STEPS.map((st) => (
              <div key={st.key} className={`tprm-step ${getStepState(st.key, assessment.status)}`}>
                {st.label}
              </div>
            ))}
          </div>

          {/* Vendor & PrayogBharti SPOC Summary */}
          <div className="form-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', fontSize: '0.82rem', color: 'var(--text-muted)' }}>
            <div><strong>Vendor Respondent:</strong> {assessment.vendor_respondent_name || '—'} ({assessment.vendor_respondent_email || '—'})</div>
            <div><strong>PrayogBharti SPOC:</strong> {assessment.evaluator_spoc_name || '—'} ({assessment.evaluator_spoc_department || 'GRC / InfoSec'})</div>
            <div><strong>Contract Period:</strong> {assessment.contract_period || '—'}</div>
            <div><strong>Data Sensitivity:</strong> {assessment.data_sensitivity || 'Pending Evaluation'}</div>
          </div>

          {assessment.status === 'REJECTED' && assessment.evaluator_conclusion && (
            <div className="alert-error" style={{ marginTop: '0.75rem' }}>
              <strong>Returned by Evaluator:</strong> {assessment.evaluator_conclusion}
            </div>
          )}
        </div>
      )}

      {/* Collapsible Audit Trail */}
      {showHistory && data?.history && (
        <div className="tprm-panel" data-testid="tprm-audit-history">
          <h3 style={{ marginTop: 0, fontSize: '0.95rem' }}>Assessment &amp; Evidence Audit History</h3>
          {data.history.length === 0 ? (
            <div className="state-message">No history events recorded yet.</div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem' }}>
              {data.history.map((h) => (
                <div key={h.id} className="tprm-evidence-item">
                  <span>
                    <strong>{h.action}</strong>
                    {h.from_status && h.to_status ? ` (${h.from_status} → ${h.to_status})` : ''} — {h.details}
                  </span>
                  <span style={{ color: 'var(--text-muted)' }}>
                    {h.performer_name || h.performer_email || 'System'} &bull; {new Date(h.created_at).toLocaleString()}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Vendor Application Details Editable Form (when editing) */}
      {permissions.can_edit_vendor_responses && (
        <details className="tprm-panel">
          <summary style={{ cursor: 'pointer', fontWeight: 700, fontSize: '0.9rem' }}>
            Introduction Sheet — Vendor &amp; Application Information
          </summary>
          <div className="form-grid" style={{ marginTop: '0.85rem' }}>
            <div className="form-group">
              <label>Application / Service Name</label>
              <input
                type="text"
                value={introMeta.application_name || ''}
                onChange={(e) => setIntroMeta((p) => ({ ...p, application_name: e.target.value }))}
              />
            </div>
            <div className="form-group">
              <label>Contract Period</label>
              <input
                type="text"
                value={introMeta.contract_period || ''}
                onChange={(e) => setIntroMeta((p) => ({ ...p, contract_period: e.target.value }))}
                placeholder="e.g. Jan 2027 - Dec 2029"
              />
            </div>
            <div className="form-group">
              <label>Vendor Address</label>
              <input
                type="text"
                value={introMeta.vendor_address || ''}
                onChange={(e) => setIntroMeta((p) => ({ ...p, vendor_address: e.target.value }))}
              />
            </div>
            <div className="form-group">
              <label>Scope of Work</label>
              <input
                type="text"
                value={introMeta.scope_of_work || ''}
                onChange={(e) => setIntroMeta((p) => ({ ...p, scope_of_work: e.target.value }))}
              />
            </div>
          </div>
        </details>
      )}

      {/* Section Navigation + Question Cards Workspace */}
      <div className="tprm-workspace-grid">
        <aside className="tprm-section-sidebar" aria-label="Questionnaire Sections">
          <div style={{ fontWeight: 700, fontSize: '0.82rem', textTransform: 'uppercase', marginBottom: '0.55rem', color: '#c7d2fe' }}>
            Sections ({sections.length})
          </div>
          <button
            type="button"
            className={`tprm-section-nav-btn ${selectedSectionId === 'ALL' ? 'active' : ''}`}
            onClick={() => setSelectedSectionId('ALL')}
          >
            <span>All Questions</span>
            <span>{localAnsweredCount}/{items.length}</span>
          </button>
          {sections.map((sec) => {
            const secItems = items.filter((it) => Number(it.section_id) === Number(sec.id));
            const secDone = secItems.filter((it) => Boolean(vendorDrafts[it.question_id]?.vendor_status)).length;
            return (
              <button
                key={sec.id}
                type="button"
                className={`tprm-section-nav-btn ${Number(selectedSectionId) === Number(sec.id) ? 'active' : ''}`}
                onClick={() => setSelectedSectionId(sec.id)}
              >
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {sec.section_order}. {sec.title}
                </span>
                <span style={{ flexShrink: 0 }}>{secDone}/{secItems.length}</span>
              </button>
            );
          })}
        </aside>

        <div>
          {/* Search & Unanswered Filter */}
          <div className="tprm-panel" style={{ display: 'flex', gap: '0.75rem', alignItems: 'center', flexWrap: 'wrap', padding: '0.8rem 1rem' }}>
            <input
              type="text"
              style={{ flex: 1, minWidth: '210px', padding: '0.5rem 0.75rem', borderRadius: '8px', border: '1px solid var(--card-border)', background: 'rgba(15,23,42,0.7)', color: '#fff' }}
              placeholder="Filter questions by number (#), keyword, or expected evidence..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
            <label style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.82rem', cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={onlyUnanswered}
                onChange={(e) => setOnlyUnanswered(e.target.checked)}
              />
              Unanswered Only
            </label>
          </div>

          {filteredItems.length === 0 ? (
            <div className="tprm-panel">
              <div className="state-message">No questions match your current section or search filter.</div>
            </div>
          ) : (
            filteredItems.map((item) => {
              const vDraft = vendorDrafts[item.question_id] || { vendor_status: '', vendor_response: '' };
              const eDraft = evalDrafts[item.question_id] || { evaluator_risk_rating: '', evaluator_conclusion: '' };
              const canAttachEvidence =
                permissions.can_edit_vendor_responses ||
                (permissions.is_evaluator && !['FINALIZED', 'APPROVED'].includes(assessment?.status));

              return (
                <div key={item.question_id} className="tprm-question-card" data-question-number={item.question_number}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '0.65rem', flexWrap: 'wrap' }}>
                    <div>
                      <span className="tprm-chip" style={{ marginRight: '0.5rem' }}>Q{item.question_number}</span>
                      <span style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>{item.section_title}</span>
                    </div>
                    {item.is_required ? (
                      <span style={{ fontSize: '0.72rem', color: '#fca5a5', fontWeight: 700 }}>* Required</span>
                    ) : (
                      <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Optional</span>
                    )}
                  </div>

                  <p style={{ marginTop: '0.55rem', marginBottom: '0.45rem', fontWeight: 600, fontSize: '0.93rem', lineHeight: 1.45 }}>
                    {item.question_text}
                  </p>

                  {item.evidence_expected && (
                    <div style={{ fontSize: '0.79rem', color: '#a5b4fc', marginBottom: '0.5rem' }}>
                      <strong>Evidence Expected:</strong> {item.evidence_expected}
                    </div>
                  )}

                  {/* VENDOR RESPONSE SECTION */}
                  <div className="tprm-vendor-zone">
                    <div style={{ fontSize: '0.74rem', fontWeight: 700, textTransform: 'uppercase', color: '#fde047', marginBottom: '0.5rem' }}>
                      Vendor Response
                    </div>
                    <div className="form-grid" style={{ gridTemplateColumns: 'minmax(180px, 230px) 1fr', gap: '0.75rem' }}>
                      <div className="form-group">
                        <label htmlFor={`q-status-${item.question_number}`}>Status *</label>
                        <select
                          id={`q-status-${item.question_number}`}
                          value={vDraft.vendor_status}
                          disabled={!permissions.can_edit_vendor_responses}
                          onChange={(e) => updateVendorField(item.question_id, 'vendor_status', e.target.value)}
                          style={{ width: '100%', padding: '0.45rem', borderRadius: '6px', background: '#0f172a', color: '#fff', border: '1px solid var(--card-border)' }}
                        >
                          <option value="">-- Select Status --</option>
                          {(item.status_options || []).map((opt) => (
                            <option key={opt} value={opt}>{opt}</option>
                          ))}
                        </select>
                      </div>
                      <div className="form-group">
                        <label htmlFor={`q-resp-${item.question_number}`}>Detailed Response / Implementation Notes</label>
                        <textarea
                          id={`q-resp-${item.question_number}`}
                          rows="2"
                          value={vDraft.vendor_response}
                          disabled={!permissions.can_edit_vendor_responses}
                          onChange={(e) => updateVendorField(item.question_id, 'vendor_response', e.target.value)}
                          placeholder="Describe your controls, scope, or compensating measures..."
                          style={{ width: '100%', padding: '0.45rem', borderRadius: '6px', background: '#0f172a', color: '#fff', border: '1px solid var(--card-border)' }}
                        />
                      </div>
                    </div>

                    {/* Evidence Attachment Zone */}
                    <div style={{ marginTop: '0.65rem' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
                        <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                          Supporting Evidence ({item.evidence?.length || 0})
                        </span>
                        {canAttachEvidence && (
                          <label style={{ fontSize: '0.76rem', color: '#818cf8', cursor: 'pointer', fontWeight: 600 }}>
                            {uploadingQId === item.question_id ? 'Uploading...' : '+ Attach File (Max 10 MB)'}
                            <input
                              type="file"
                              style={{ display: 'none' }}
                              disabled={uploadingQId === item.question_id}
                              accept=".pdf,.doc,.docx,.txt,.md,.csv,.xlsx,.png,.jpg,.jpeg,.json"
                              onChange={(e) => {
                                const f = e.target.files?.[0];
                                if (f) handleEvidenceUpload(item.question_id, f);
                                e.target.value = '';
                              }}
                            />
                          </label>
                        )}
                      </div>

                      {item.evidence && item.evidence.length > 0 && (
                        <div className="tprm-evidence-list">
                          {item.evidence.map((ev) => (
                            <div key={ev.id} className="tprm-evidence-item">
                              <span>
                                <strong>{ev.original_file_name}</strong> ({formatBytes(ev.file_size_bytes)})
                              </span>
                              <div style={{ display: 'flex', gap: '0.4rem' }}>
                                <button
                                  type="button"
                                  className="btn-secondary"
                                  style={{ padding: '0.2rem 0.5rem', fontSize: '0.72rem' }}
                                  onClick={() => downloadQuestionEvidence(assessmentId, ev.id, ev.original_file_name)}
                                >
                                  Download
                                </button>
                                {canAttachEvidence && (
                                  <button
                                    type="button"
                                    className="btn-secondary"
                                    style={{ padding: '0.2rem 0.5rem', fontSize: '0.72rem', color: '#fca5a5' }}
                                    onClick={() => handleDeleteEvidence(ev.id)}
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
                  </div>

                  {/* PRAYOGBHARTI EVALUATOR SECTION (Strictly hidden/disabled from vendor edits) */}
                  {(permissions.is_evaluator || permissions.is_read_only_auditor || ['FINALIZED', 'IN_REVIEW', 'APPROVED'].includes(assessment?.status)) && (
                    <div className="tprm-evaluator-zone" data-testid={`evaluator-zone-q${item.question_number}`}>
                      <div style={{ fontSize: '0.74rem', fontWeight: 700, textTransform: 'uppercase', color: '#cbd5e1', marginBottom: '0.5rem' }}>
                        PrayogBharti Evaluator Review {!permissions.can_edit_evaluator_fields && '(Read-Only)'}
                      </div>
                      <div className="form-grid" style={{ gridTemplateColumns: 'minmax(180px, 230px) 1fr', gap: '0.75rem' }}>
                        <div className="form-group">
                          <label htmlFor={`q-risk-${item.question_number}`}>Risk Rating (PrayogBharti)</label>
                          <select
                            id={`q-risk-${item.question_number}`}
                            value={eDraft.evaluator_risk_rating}
                            disabled={!permissions.can_edit_evaluator_fields}
                            onChange={(e) => updateEvalField(item.question_id, 'evaluator_risk_rating', e.target.value)}
                            style={{ width: '100%', padding: '0.45rem', borderRadius: '6px', background: '#0f172a', color: '#fff', border: '1px solid var(--card-border)' }}
                          >
                            <option value="">-- Unrated --</option>
                            {(item.risk_rating_options || []).map((opt) => (
                              <option key={opt} value={opt}>{opt}</option>
                            ))}
                          </select>
                        </div>
                        <div className="form-group">
                          <label htmlFor={`q-conc-${item.question_number}`}>Conclusion (PrayogBharti)</label>
                          <input
                            id={`q-conc-${item.question_number}`}
                            type="text"
                            value={eDraft.evaluator_conclusion}
                            disabled={!permissions.can_edit_evaluator_fields}
                            onChange={(e) => updateEvalField(item.question_id, 'evaluator_conclusion', e.target.value)}
                            placeholder="Evaluator assessment note / remediation condition..."
                            style={{ width: '100%', padding: '0.45rem', borderRadius: '6px', background: '#0f172a', color: '#fff', border: '1px solid var(--card-border)' }}
                          />
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* Vendor Submission Confirmation Modal */}
      {confirmSubmitModal && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Confirm Questionnaire Submission">
          <div className="modal-card" style={{ maxWidth: '480px' }}>
            <div className="modal-header">
              <h2 className="modal-title">Submit Questionnaire Assessment</h2>
              <button type="button" className="btn-close" onClick={() => setConfirmSubmitModal(false)}>&times;</button>
            </div>
            <p style={{ fontSize: '0.88rem', lineHeight: 1.5 }}>
              You have answered <strong>{localAnsweredCount} of {items.length}</strong> questions.
              All required questions must be completed before submission. Once submitted, PrayogBharti evaluators will review your responses and evidence.
            </p>
            <div className="modal-actions">
              <button type="button" className="btn-secondary" onClick={() => setConfirmSubmitModal(false)}>Cancel</button>
              <button type="button" className="btn-primary" disabled={submitting} onClick={handleSubmitAssessment}>
                {submitting ? 'Submitting...' : 'Confirm & Submit'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Evaluator Finalization Modal */}
      {showFinalizeModal && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Finalize PrayogBharti Evaluation">
          <div className="modal-card" style={{ maxWidth: '540px' }}>
            <div className="modal-header">
              <h2 className="modal-title">Finalize PrayogBharti TPRM Outcome</h2>
              <button type="button" className="btn-close" onClick={() => setShowFinalizeModal(false)}>&times;</button>
            </div>
            <form onSubmit={handleFinalizeSubmit} className="risk-form">
              <div className="form-group">
                <label>Evaluation Decision</label>
                <select
                  value={finalizeForm.decision}
                  onChange={(e) => setFinalizeForm((p) => ({ ...p, decision: e.target.value }))}
                >
                  <option value="FINALIZED">Finalize Assessment Outcome</option>
                  <option value="REJECTED">Return to Vendor for Clarifications</option>
                </select>
              </div>
              {finalizeForm.decision === 'FINALIZED' && (
                <div className="form-grid">
                  <div className="form-group">
                    <label>Overall Risk Outcome *</label>
                    <select
                      value={finalizeForm.overall_risk_outcome}
                      onChange={(e) => setFinalizeForm((p) => ({ ...p, overall_risk_outcome: e.target.value }))}
                      required
                    >
                      <option value="No Risk">No Risk</option>
                      <option value="Low">Low</option>
                      <option value="Medium">Medium</option>
                      <option value="High">High</option>
                    </select>
                  </div>
                  <div className="form-group">
                    <label>Data Sensitivity Classification</label>
                    <select
                      value={finalizeForm.data_sensitivity}
                      onChange={(e) => setFinalizeForm((p) => ({ ...p, data_sensitivity: e.target.value }))}
                    >
                      <option value="">Not Set</option>
                      <option value="HIGH_RISK">High Risk</option>
                      <option value="MEDIUM_RISK">Medium Risk</option>
                      <option value="LOW_RISK">Low Risk</option>
                      <option value="NO_RISK">No Risk</option>
                    </select>
                  </div>
                </div>
              )}
              <div className="form-group">
                <label>
                  Overall Evaluator Conclusion {finalizeForm.decision === 'REJECTED' ? '*' : '(Summary Notes)'}
                </label>
                <textarea
                  rows="3"
                  required={finalizeForm.decision === 'REJECTED'}
                  value={finalizeForm.evaluator_conclusion}
                  onChange={(e) => setFinalizeForm((p) => ({ ...p, evaluator_conclusion: e.target.value }))}
                  placeholder="Enter final PrayogBharti InfoSec/GRC decision and conditions..."
                />
              </div>
              <div className="modal-actions">
                <button type="button" className="btn-secondary" onClick={() => setShowFinalizeModal(false)}>Cancel</button>
                <button type="submit" className="btn-primary" disabled={submitting}>
                  {submitting ? 'Saving...' : finalizeForm.decision === 'FINALIZED' ? 'Finalize Outcome' : 'Return to Vendor'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
