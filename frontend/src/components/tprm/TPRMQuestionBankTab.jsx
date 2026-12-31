import React, { useEffect, useState } from 'react';
import {
  listQuestionBankVersions,
  getQuestionBankVersionDetails,
  createQuestionBankVersion,
  updateQuestionBankVersion,
  addQuestionToVersion,
} from '../../services/tprmService';

export default function TPRMQuestionBankTab({ canManage }) {
  const [versions, setVersions] = useState([]);
  const [selectedDetails, setSelectedDetails] = useState(null);
  const [sectionFilter, setSectionFilter] = useState('ALL');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [feedback, setFeedback] = useState(null);

  const [showCloneModal, setShowCloneModal] = useState(false);
  const [cloneForm, setCloneForm] = useState({
    clone_from_version_id: '',
    version_label: '2.1',
    title: 'Third Party Vendor Security & Privacy Assessment Questionnaire (Custom Revision)',
  });

  const [showAddQModal, setShowAddQModal] = useState(false);
  const [newQForm, setNewQForm] = useState({
    section_title: '',
    question_text: '',
    evidence_expected: '',
  });

  const loadVersions = async (focusId = null) => {
    try {
      setLoading(true);
      setError(null);
      const list = await listQuestionBankVersions();
      setVersions(list || []);
      const targetId = focusId || selectedDetails?.version?.id || list?.[0]?.id;
      if (targetId) {
        const det = await getQuestionBankVersionDetails(targetId);
        setSelectedDetails(det);
      }
    } catch (err) {
      setError(err.message || 'Failed to load question bank');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadVersions();
  }, []);

  const handleSelectVersion = async (vId) => {
    try {
      setError(null);
      setSectionFilter('ALL');
      const det = await getQuestionBankVersionDetails(vId);
      setSelectedDetails(det);
    } catch (err) {
      setError(err.message || 'Failed to load questionnaire version');
    }
  };

  const handleCloneSubmit = async (e) => {
    e.preventDefault();
    try {
      setError(null);
      const created = await createQuestionBankVersion(cloneForm);
      setShowCloneModal(false);
      setFeedback(`Cloned version ${created.version.version_label} cleanly. Original V2.0 remains locked.`);
      await loadVersions(created.version.id);
    } catch (err) {
      setError(err.message || 'Failed to create future version');
    }
  };

  const handleAddQuestionSubmit = async (e) => {
    e.preventDefault();
    if (!selectedDetails?.version?.id) return;
    try {
      setError(null);
      await addQuestionToVersion(selectedDetails.version.id, newQForm);
      setShowAddQModal(false);
      setNewQForm({ section_title: '', question_text: '', evidence_expected: '' });
      setFeedback('Question added to custom draft version.');
      await handleSelectVersion(selectedDetails.version.id);
    } catch (err) {
      setError(err.message || 'Failed to add question');
    }
  };

  const handleActivateVersion = async (versionId) => {
    try {
      setError(null);
      await updateQuestionBankVersion(versionId, { status: 'ACTIVE' });
      setFeedback('Custom questionnaire version activated for future assessments.');
      await loadVersions(versionId);
    } catch (err) {
      setError(err.message || 'Failed to activate version');
    }
  };

  const activeVer = selectedDetails?.version;
  const visibleQuestions = (selectedDetails?.questions || []).filter((q) =>
    sectionFilter === 'ALL' ? true : Number(q.section_id) === Number(sectionFilter)
  );

  return (
    <div data-testid="tprm-question-bank">
      {feedback && (
        <div className="alert" style={{ background: 'rgba(34, 197, 94, 0.16)', border: '1px solid rgba(34, 197, 94, 0.4)', color: '#86efac', marginBottom: '0.85rem' }}>
          {feedback}
        </div>
      )}
      {error && <div className="alert-error" style={{ marginBottom: '0.85rem' }}>{error}</div>}

      <div className="tprm-panel">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem', marginBottom: '0.85rem' }}>
          <div>
            <h2 style={{ margin: 0, fontSize: '1.05rem' }}>Questionnaire Versions &amp; Governance</h2>
            <p style={{ margin: '0.25rem 0 0', fontSize: '0.8rem', color: 'var(--text-muted)' }}>
              Official PrayogBharti V2.0 (109 questions) is permanently locked to preserve audit integrity. Clone to create future revisions.
            </p>
          </div>
          {canManage && versions.length > 0 && (
            <button
              type="button"
              className="btn-primary"
              onClick={() => {
                setCloneForm((p) => ({ ...p, clone_from_version_id: String(activeVer?.id || versions[0].id) }));
                setShowCloneModal(true);
              }}
            >
              + Create Future Version (Clone)
            </button>
          )}
        </div>

        <div className="table-card">
          <table className="risk-table">
            <thead>
              <tr>
                <th>Version</th>
                <th>Title</th>
                <th>Sections / Questions</th>
                <th>Status</th>
                <th>Lock State</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {versions.map((v) => (
                <tr key={v.id}>
                  <td style={{ fontWeight: 700 }}>
                    v{v.version_label} {v.is_official ? '(Official)' : ''}
                  </td>
                  <td>{v.title}</td>
                  <td>{v.section_count} sections / {v.question_count} questions</td>
                  <td><span className="status-badge status-granted">{v.status}</span></td>
                  <td>{v.is_locked ? 'Locked Baseline' : 'Editable Custom'}</td>
                  <td>
                    <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
                      <button
                        type="button"
                        className="btn-secondary"
                        style={{ padding: '0.28rem 0.6rem', fontSize: '0.75rem' }}
                        onClick={() => handleSelectVersion(v.id)}
                      >
                        Inspect Questions
                      </button>
                      {canManage && !v.is_locked && v.status === 'DRAFT' && (
                        <button
                          type="button"
                          className="btn-primary"
                          style={{ padding: '0.28rem 0.6rem', fontSize: '0.75rem' }}
                          onClick={() => handleActivateVersion(v.id)}
                        >
                          Publish Active
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Selected Version Questions Table */}
      {!loading && activeVer && (
        <div className="tprm-panel">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem', marginBottom: '0.85rem' }}>
            <div>
              <h3 style={{ margin: 0, fontSize: '0.98rem' }}>
                Question Bank: v{activeVer.version_label} ({selectedDetails?.questions?.length || 0} Questions)
              </h3>
              <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                {activeVer.organisation} &bull; {activeVer.classification}
              </span>
            </div>
            <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center' }}>
              <select
                value={sectionFilter}
                onChange={(e) => setSectionFilter(e.target.value)}
                style={{ padding: '0.4rem 0.65rem', borderRadius: '6px', background: '#0f172a', color: '#fff', border: '1px solid var(--card-border)' }}
              >
                <option value="ALL">All 18 Sections ({selectedDetails?.questions?.length || 0})</option>
                {(selectedDetails?.sections || []).map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.section_order}. {s.title} ({s.question_count})
                  </option>
                ))}
              </select>
              {canManage && !activeVer.is_locked && (
                <button type="button" className="btn-primary" onClick={() => setShowAddQModal(true)}>
                  + Add Question
                </button>
              )}
            </div>
          </div>

          <div className="table-card">
            <table className="risk-table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>Section</th>
                  <th>Official Question</th>
                  <th>Evidence Expected</th>
                </tr>
              </thead>
              <tbody>
                {visibleQuestions.map((q) => (
                  <tr key={q.id}>
                    <td style={{ fontWeight: 700, whiteSpace: 'nowrap' }}>{q.question_number}</td>
                    <td style={{ fontSize: '0.8rem', color: '#c7d2fe' }}>{q.section_title}</td>
                    <td style={{ fontSize: '0.83rem' }}>{q.question_text}</td>
                    <td style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>{q.evidence_expected || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Clone Future Version Modal */}
      {showCloneModal && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Create Future Questionnaire Version">
          <div className="modal-card" style={{ maxWidth: '500px' }}>
            <div className="modal-header">
              <h2 className="modal-title">Clone Questionnaire for Future Version</h2>
              <button type="button" className="btn-close" onClick={() => setShowCloneModal(false)}>&times;</button>
            </div>
            <form onSubmit={handleCloneSubmit} className="risk-form">
              <div className="form-group">
                <label>New Version Label *</label>
                <input
                  type="text"
                  required
                  value={cloneForm.version_label}
                  onChange={(e) => setCloneForm((p) => ({ ...p, version_label: e.target.value }))}
                  placeholder="e.g. 2.1 or 3.0"
                />
              </div>
              <div className="form-group">
                <label>Questionnaire Title *</label>
                <input
                  type="text"
                  required
                  value={cloneForm.title}
                  onChange={(e) => setCloneForm((p) => ({ ...p, title: e.target.value }))}
                />
              </div>
              <div className="modal-actions">
                <button type="button" className="btn-secondary" onClick={() => setShowCloneModal(false)}>Cancel</button>
                <button type="submit" className="btn-primary">Create Draft Version</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Add Question Modal (only unlocked draft versions) */}
      {showAddQModal && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Add Custom Question">
          <div className="modal-card" style={{ maxWidth: '520px' }}>
            <div className="modal-header">
              <h2 className="modal-title">Add Question to v{activeVer?.version_label}</h2>
              <button type="button" className="btn-close" onClick={() => setShowAddQModal(false)}>&times;</button>
            </div>
            <form onSubmit={handleAddQuestionSubmit} className="risk-form">
              <div className="form-group">
                <label>Section Heading *</label>
                <input
                  type="text"
                  required
                  value={newQForm.section_title}
                  onChange={(e) => setNewQForm((p) => ({ ...p, section_title: e.target.value }))}
                  placeholder="e.g. AI Governance & Model Security"
                />
              </div>
              <div className="form-group">
                <label>Question Text *</label>
                <textarea
                  rows="3"
                  required
                  value={newQForm.question_text}
                  onChange={(e) => setNewQForm((p) => ({ ...p, question_text: e.target.value }))}
                />
              </div>
              <div className="form-group">
                <label>Evidence Expected</label>
                <input
                  type="text"
                  value={newQForm.evidence_expected}
                  onChange={(e) => setNewQForm((p) => ({ ...p, evidence_expected: e.target.value }))}
                />
              </div>
              <div className="modal-actions">
                <button type="button" className="btn-secondary" onClick={() => setShowAddQModal(false)}>Cancel</button>
                <button type="submit" className="btn-primary">Add Question</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
