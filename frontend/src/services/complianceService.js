import { apiFetch, downloadAuthorizedFile } from './apiClient';

const BASE = '/api/compliance';

async function parseErrorMessage(response) {
  const errorData = await response.json().catch(() => ({}));
  return errorData.message || errorData.error || `HTTP error! Status: ${response.status}`;
}

export async function getComplianceOverview() {
  const res = await apiFetch(`${BASE}/overview`, { method: 'GET' });
  if (!res.ok) throw new Error(await parseErrorMessage(res));
  return (await res.json()).data;
}

export async function getComplianceControls(params = {}) {
  const qs = new URLSearchParams();
  if (params.framework) qs.append('framework', params.framework);
  if (params.status) qs.append('status', params.status);
  if (params.search) qs.append('search', params.search);
  const url = qs.toString() ? `${BASE}/controls?${qs.toString()}` : `${BASE}/controls`;
  const res = await apiFetch(url, { method: 'GET' });
  if (!res.ok) throw new Error(await parseErrorMessage(res));
  return (await res.json()).data;
}

export async function createComplianceControl(payload) {
  const res = await apiFetch(`${BASE}/controls`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(await parseErrorMessage(res));
  return (await res.json()).data;
}

export async function updateComplianceControl(id, payload) {
  const res = await apiFetch(`${BASE}/controls/${id}`, {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(await parseErrorMessage(res));
  return (await res.json()).data;
}

export async function deleteComplianceControl(id) {
  const res = await apiFetch(`${BASE}/controls/${id}`, { method: 'DELETE' });
  if (!res.ok) throw new Error(await parseErrorMessage(res));
  return await res.json();
}

export async function evaluateComplianceControls(controlId = null) {
  const url = controlId ? `${BASE}/controls/${controlId}/evaluate` : `${BASE}/controls/evaluate`;
  const res = await apiFetch(url, { method: 'POST', body: JSON.stringify({}) });
  if (!res.ok) throw new Error(await parseErrorMessage(res));
  return await res.json();
}

export async function seedStarterDpdpControls() {
  const res = await apiFetch(`${BASE}/controls/seed-dpdp`, { method: 'POST', body: JSON.stringify({}) });
  if (!res.ok) throw new Error(await parseErrorMessage(res));
  return (await res.json()).data;
}

export async function getControlMappings(controlId) {
  const res = await apiFetch(`${BASE}/controls/${controlId}/evidence`, { method: 'GET' });
  if (!res.ok) throw new Error(await parseErrorMessage(res));
  return (await res.json()).data;
}

export async function mapEvidenceToControl(controlId, evidenceId, notes = '') {
  const res = await apiFetch(`${BASE}/controls/${controlId}/evidence`, {
    method: 'POST',
    body: JSON.stringify({ evidence_id: evidenceId, notes }),
  });
  if (!res.ok) throw new Error(await parseErrorMessage(res));
  return (await res.json()).data;
}

export async function unmapEvidenceFromControl(controlId, evidenceId) {
  const res = await apiFetch(`${BASE}/controls/${controlId}/evidence/${evidenceId}`, {
    method: 'DELETE',
  });
  if (!res.ok) throw new Error(await parseErrorMessage(res));
  return await res.json();
}

export async function getComplianceEvidence(params = {}) {
  const qs = new URLSearchParams();
  if (params.status) qs.append('status', params.status);
  if (params.search) qs.append('search', params.search);
  const url = qs.toString() ? `${BASE}/evidence?${qs.toString()}` : `${BASE}/evidence`;
  const res = await apiFetch(url, { method: 'GET' });
  if (!res.ok) throw new Error(await parseErrorMessage(res));
  return (await res.json()).data;
}

export async function uploadComplianceEvidence(file, metadata = {}) {
  const formData = new FormData();
  if (file) formData.append('file', file);
  if (metadata.title) formData.append('title', metadata.title);
  if (metadata.description) formData.append('description', metadata.description);
  if (metadata.source_type) formData.append('source_type', metadata.source_type);
  if (metadata.expires_at) formData.append('expires_at', metadata.expires_at);
  if (metadata.freshness_days) formData.append('freshness_days', String(metadata.freshness_days));
  if (metadata.control_id) formData.append('control_id', String(metadata.control_id));
  if (metadata.policy_id) formData.append('policy_id', String(metadata.policy_id));

  const res = await apiFetch(`${BASE}/evidence`, {
    method: 'POST',
    body: formData,
  });
  if (!res.ok) throw new Error(await parseErrorMessage(res));
  return (await res.json()).data;
}

export async function updateComplianceEvidence(id, payload) {
  const res = await apiFetch(`${BASE}/evidence/${id}`, {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(await parseErrorMessage(res));
  return (await res.json()).data;
}

export async function downloadComplianceEvidence(id, fallbackName = 'compliance-evidence') {
  return downloadAuthorizedFile(`${BASE}/evidence/${id}/download`, fallbackName);
}

export async function deleteComplianceEvidence(id) {
  const res = await apiFetch(`${BASE}/evidence/${id}`, { method: 'DELETE' });
  if (!res.ok) throw new Error(await parseErrorMessage(res));
  return await res.json();
}

export async function getComplianceTasks(params = {}) {
  const qs = new URLSearchParams();
  if (params.status) qs.append('status', params.status);
  if (params.control_id) qs.append('control_id', String(params.control_id));
  const url = qs.toString() ? `${BASE}/tasks?${qs.toString()}` : `${BASE}/tasks`;
  const res = await apiFetch(url, { method: 'GET' });
  if (!res.ok) throw new Error(await parseErrorMessage(res));
  return (await res.json()).data;
}

export async function createComplianceTask(payload) {
  const res = await apiFetch(`${BASE}/tasks`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(await parseErrorMessage(res));
  return (await res.json()).data;
}

export async function updateComplianceTask(id, payload) {
  const res = await apiFetch(`${BASE}/tasks/${id}`, {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(await parseErrorMessage(res));
  return (await res.json()).data;
}

export async function deleteComplianceTask(id) {
  const res = await apiFetch(`${BASE}/tasks/${id}`, { method: 'DELETE' });
  if (!res.ok) throw new Error(await parseErrorMessage(res));
  return await res.json();
}

export async function getComplianceHistory(params = {}) {
  const qs = new URLSearchParams();
  if (params.entity_type) qs.append('entity_type', params.entity_type);
  const url = qs.toString() ? `${BASE}/history?${qs.toString()}` : `${BASE}/history`;
  const res = await apiFetch(url, { method: 'GET' });
  if (!res.ok) throw new Error(await parseErrorMessage(res));
  return (await res.json()).data;
}

export async function exportComplianceReport(format = 'csv') {
  if (format === 'csv') {
    return downloadAuthorizedFile(`${BASE}/reports/export?format=csv`, 'trustsphere-compliance-report.csv');
  }
  const res = await apiFetch(`${BASE}/reports/export?format=json`, { method: 'GET' });
  if (!res.ok) throw new Error(await parseErrorMessage(res));
  return (await res.json()).data;
}

export async function getNotifications() {
  const res = await apiFetch(`${BASE}/notifications`, { method: 'GET' });
  if (!res.ok) throw new Error(await parseErrorMessage(res));
  return await res.json();
}

export async function markNotificationRead(id) {
  const res = await apiFetch(`${BASE}/notifications/${id}/read`, { method: 'POST', body: JSON.stringify({}) });
  if (!res.ok) throw new Error(await parseErrorMessage(res));
  return await res.json();
}

export async function markAllNotificationsRead() {
  const res = await apiFetch(`${BASE}/notifications/read-all`, { method: 'POST', body: JSON.stringify({}) });
  if (!res.ok) throw new Error(await parseErrorMessage(res));
  return await res.json();
}
