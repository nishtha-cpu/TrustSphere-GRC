import { apiFetch, downloadAuthorizedFile } from './apiClient';

const API_BASE_URL = '/api/tprm';

async function parseError(res, fallback) {
  const data = await res.json().catch(() => ({}));
  return data.error || data.message || fallback;
}

// Legacy Vendor + Score Endpoints (Preserved)
export async function listVendors(params = {}) {
  const queryParams = new URLSearchParams();
  if (params.status) queryParams.append('status', params.status);
  if (params.risk_classification) queryParams.append('risk_classification', params.risk_classification);
  if (params.search) queryParams.append('search', params.search);

  const url = queryParams.toString() ? `${API_BASE_URL}/vendors?${queryParams}` : `${API_BASE_URL}/vendors`;
  const res = await apiFetch(url, { method: 'GET' });
  if (!res.ok) throw new Error(await parseError(res, 'Failed to list vendors'));
  return (await res.json()).data;
}

export async function getVendorById(id) {
  const res = await apiFetch(`${API_BASE_URL}/vendors/${id}`, { method: 'GET' });
  if (!res.ok) throw new Error(await parseError(res, 'Failed to get vendor details'));
  return (await res.json()).data;
}

export async function createVendor(vendorData) {
  const res = await apiFetch(`${API_BASE_URL}/vendors`, {
    method: 'POST',
    body: JSON.stringify(vendorData),
  });
  if (!res.ok) throw new Error(await parseError(res, 'Failed to create vendor'));
  return (await res.json()).data;
}

export async function createTPRMAssessment(vendorId, assessmentData) {
  const res = await apiFetch(`${API_BASE_URL}/vendors/${vendorId}/assessments`, {
    method: 'POST',
    body: JSON.stringify(assessmentData),
  });
  if (!res.ok) throw new Error(await parseError(res, 'Failed to create TPRM assessment'));
  return (await res.json()).data;
}

export async function addTPRMFinding(vendorId, findingData) {
  const res = await apiFetch(`${API_BASE_URL}/vendors/${vendorId}/findings`, {
    method: 'POST',
    body: JSON.stringify(findingData),
  });
  if (!res.ok) throw new Error(await parseError(res, 'Failed to add TPRM finding'));
  return (await res.json()).data;
}

// Participants
export async function listParticipants() {
  const res = await apiFetch(`${API_BASE_URL}/participants`, { method: 'GET' });
  if (!res.ok) throw new Error(await parseError(res, 'Failed to fetch participants'));
  return (await res.json()).data;
}

// Question Bank & Versions
export async function listQuestionBankVersions() {
  const res = await apiFetch(`${API_BASE_URL}/question-bank/versions`, { method: 'GET' });
  if (!res.ok) throw new Error(await parseError(res, 'Failed to load question bank versions'));
  return (await res.json()).data;
}

export async function getQuestionBankVersionDetails(versionId) {
  const res = await apiFetch(`${API_BASE_URL}/question-bank/versions/${versionId}`, { method: 'GET' });
  if (!res.ok) throw new Error(await parseError(res, 'Failed to load questionnaire version'));
  return (await res.json()).data;
}

export async function createQuestionBankVersion(payload) {
  const res = await apiFetch(`${API_BASE_URL}/question-bank/versions`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(await parseError(res, 'Failed to create questionnaire version'));
  return (await res.json()).data;
}

export async function updateQuestionBankVersion(versionId, payload) {
  const res = await apiFetch(`${API_BASE_URL}/question-bank/versions/${versionId}`, {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(await parseError(res, 'Failed to update questionnaire version'));
  return (await res.json()).data;
}

export async function addQuestionToVersion(versionId, payload) {
  const res = await apiFetch(`${API_BASE_URL}/question-bank/versions/${versionId}/questions`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(await parseError(res, 'Failed to add question'));
  return (await res.json()).data;
}

// Questionnaire V2.0 Assessments
export async function listAssessments(params = {}) {
  const qs = new URLSearchParams();
  if (params.vendor_id) qs.append('vendor_id', params.vendor_id);
  if (params.status) qs.append('status', params.status);
  if (params.search) qs.append('search', params.search);
  const url = qs.toString() ? `${API_BASE_URL}/assessments?${qs}` : `${API_BASE_URL}/assessments`;
  const res = await apiFetch(url, { method: 'GET' });
  if (!res.ok) throw new Error(await parseError(res, 'Failed to load vendor assessments'));
  return (await res.json()).data;
}

export async function createQuestionnaireAssessment(payload) {
  const res = await apiFetch(`${API_BASE_URL}/assessments`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(await parseError(res, 'Failed to create vendor assessment'));
  return (await res.json()).data;
}

export async function getQuestionnaireAssessmentById(id) {
  const res = await apiFetch(`${API_BASE_URL}/assessments/${id}`, { method: 'GET' });
  if (!res.ok) throw new Error(await parseError(res, 'Failed to fetch assessment details'));
  return (await res.json()).data;
}

export async function shareAssessment(id, payload = {}) {
  const res = await apiFetch(`${API_BASE_URL}/assessments/${id}/share`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(await parseError(res, 'Failed to share questionnaire'));
  return (await res.json()).data;
}

export async function saveVendorResponses(id, payload) {
  const res = await apiFetch(`${API_BASE_URL}/assessments/${id}/responses`, {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(await parseError(res, 'Failed to save draft responses'));
  return (await res.json()).data;
}

export async function submitVendorAssessment(id) {
  const res = await apiFetch(`${API_BASE_URL}/assessments/${id}/submit`, {
    method: 'POST',
    body: JSON.stringify({}),
  });
  if (!res.ok) throw new Error(await parseError(res, 'Failed to submit assessment'));
  return (await res.json()).data;
}

export async function startEvaluatorReview(id) {
  const res = await apiFetch(`${API_BASE_URL}/assessments/${id}/start-review`, {
    method: 'POST',
    body: JSON.stringify({}),
  });
  if (!res.ok) throw new Error(await parseError(res, 'Failed to start evaluator review'));
  return (await res.json()).data;
}

export async function saveEvaluatorRatings(id, payload) {
  const res = await apiFetch(`${API_BASE_URL}/assessments/${id}/evaluate`, {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(await parseError(res, 'Failed to save evaluator ratings'));
  return (await res.json()).data;
}

export async function finalizeAssessment(id, payload) {
  const res = await apiFetch(`${API_BASE_URL}/assessments/${id}/finalize`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(await parseError(res, 'Failed to finalize assessment'));
  return (await res.json()).data;
}

export async function uploadQuestionEvidence(assessmentId, questionId, file) {
  const formData = new FormData();
  formData.append('file', file);
  const res = await apiFetch(`${API_BASE_URL}/assessments/${assessmentId}/questions/${questionId}/evidence`, {
    method: 'POST',
    body: formData,
  });
  if (!res.ok) throw new Error(await parseError(res, 'Failed to upload evidence file'));
  return (await res.json()).data;
}

export async function downloadQuestionEvidence(assessmentId, evidenceId, fallbackName = 'tprm-evidence') {
  return downloadAuthorizedFile(
    `${API_BASE_URL}/assessments/${assessmentId}/evidence/${evidenceId}/download`,
    fallbackName
  );
}

export async function deleteQuestionEvidence(assessmentId, evidenceId) {
  const res = await apiFetch(`${API_BASE_URL}/assessments/${assessmentId}/evidence/${evidenceId}`, {
    method: 'DELETE',
  });
  if (!res.ok) throw new Error(await parseError(res, 'Failed to delete evidence'));
  return await res.json();
}
