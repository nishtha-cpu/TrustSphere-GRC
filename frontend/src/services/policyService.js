import { apiFetch, getStoredToken, downloadAuthorizedFile } from './apiClient';

/**
 * Service to handle Policy Management, Versioning, Document Upload & Approval Workflow API calls
 */

const API_BASE_URL = '/api';

async function parseErrorMessage(response) {
  const errorData = await response.json().catch(() => ({}));
  return errorData.message || errorData.error || `HTTP error! Status: ${response.status}`;
}

export async function getPolicyDashboard() {
  const response = await apiFetch(`${API_BASE_URL}/policies/dashboard/summary`, { method: 'GET' });
  if (!response.ok) throw new Error(await parseErrorMessage(response));
  const result = await response.json();
  return result.data;
}

export async function getPolicies(params = {}) {
  const queryParams = new URLSearchParams();

  if (!getStoredToken() && params.tenant_id) {
    queryParams.append('tenant_id', params.tenant_id);
  }

  if (params.status) queryParams.append('status', params.status);
  if (params.policy_type) queryParams.append('policy_type', params.policy_type);
  if (params.owner_id) queryParams.append('owner_id', params.owner_id);
  if (params.search) queryParams.append('search', params.search);

  const queryString = queryParams.toString();
  const url = queryString ? `${API_BASE_URL}/policies?${queryString}` : `${API_BASE_URL}/policies`;

  const response = await apiFetch(url, { method: 'GET' });
  if (!response.ok) throw new Error(await parseErrorMessage(response));
  const result = await response.json();
  return result.data;
}

export async function getPolicyById(policyId) {
  const response = await apiFetch(`${API_BASE_URL}/policies/${policyId}`, { method: 'GET' });
  if (!response.ok) throw new Error(await parseErrorMessage(response));
  const result = await response.json();
  return result.data;
}

export async function createPolicy(policyData) {
  const response = await apiFetch(`${API_BASE_URL}/policies`, {
    method: 'POST',
    body: JSON.stringify(policyData)
  });
  if (!response.ok) throw new Error(await parseErrorMessage(response));
  const result = await response.json();
  return result.data;
}

export async function updatePolicy(policyId, policyData) {
  const response = await apiFetch(`${API_BASE_URL}/policies/${policyId}`, {
    method: 'PUT',
    body: JSON.stringify(policyData)
  });
  if (!response.ok) throw new Error(await parseErrorMessage(response));
  const result = await response.json();
  return result.data;
}

export async function deletePolicy(policyId) {
  const response = await apiFetch(`${API_BASE_URL}/policies/${policyId}`, {
    method: 'DELETE'
  });
  if (!response.ok) throw new Error(await parseErrorMessage(response));
  return await response.json();
}

export async function createPolicyVersion(policyId, versionData) {
  const response = await apiFetch(`${API_BASE_URL}/policies/${policyId}/versions`, {
    method: 'POST',
    body: JSON.stringify(versionData)
  });
  if (!response.ok) throw new Error(await parseErrorMessage(response));
  const result = await response.json();
  return result.data;
}

export async function updatePolicyVersion(versionId, versionData) {
  const response = await apiFetch(`${API_BASE_URL}/policy-versions/${versionId}`, {
    method: 'PUT',
    body: JSON.stringify(versionData)
  });
  if (!response.ok) throw new Error(await parseErrorMessage(response));
  const result = await response.json();
  return result.data;
}

export async function getPolicyVersions(policyId) {
  const response = await apiFetch(`${API_BASE_URL}/policies/${policyId}/versions`, { method: 'GET' });
  if (!response.ok) throw new Error(await parseErrorMessage(response));
  const result = await response.json();
  return result.data;
}

export async function getPolicyVersionById(versionId) {
  const response = await apiFetch(`${API_BASE_URL}/policy-versions/${versionId}`, { method: 'GET' });
  if (!response.ok) throw new Error(await parseErrorMessage(response));
  const result = await response.json();
  return result.data;
}

export async function reviewPolicyVersion(versionId, reviewerId, comments = null) {
  const response = await apiFetch(`${API_BASE_URL}/policy-versions/${versionId}/review`, {
    method: 'PUT',
    body: JSON.stringify({ reviewer_id: reviewerId, comments })
  });
  if (!response.ok) throw new Error(await parseErrorMessage(response));
  const result = await response.json();
  return result.data;
}

export async function approvePolicyVersion(versionId, approverId, setAsCurrent = true, comments = null) {
  const response = await apiFetch(`${API_BASE_URL}/policy-versions/${versionId}/approve`, {
    method: 'PUT',
    body: JSON.stringify({ approver_id: approverId, set_as_current: setAsCurrent, comments })
  });
  if (!response.ok) throw new Error(await parseErrorMessage(response));
  const result = await response.json();
  return result.data;
}

export async function submitPolicyForReview(policyId, payload = {}) {
  const response = await apiFetch(`${API_BASE_URL}/policies/${policyId}/submit-review`, {
    method: 'POST',
    body: JSON.stringify(payload)
  });
  if (!response.ok) throw new Error(await parseErrorMessage(response));
  const result = await response.json();
  return result.data;
}

export async function startPolicyReview(policyId, payload = {}) {
  const response = await apiFetch(`${API_BASE_URL}/policies/${policyId}/start-review`, {
    method: 'POST',
    body: JSON.stringify(payload)
  });
  if (!response.ok) throw new Error(await parseErrorMessage(response));
  const result = await response.json();
  return result.data;
}

export async function approvePolicy(policyId, payload = {}) {
  const response = await apiFetch(`${API_BASE_URL}/policies/${policyId}/approve`, {
    method: 'POST',
    body: JSON.stringify(payload)
  });
  if (!response.ok) throw new Error(await parseErrorMessage(response));
  const result = await response.json();
  return result.data;
}

export async function rejectPolicy(policyId, payload = {}) {
  const response = await apiFetch(`${API_BASE_URL}/policies/${policyId}/reject`, {
    method: 'POST',
    body: JSON.stringify(payload)
  });
  if (!response.ok) throw new Error(await parseErrorMessage(response));
  const result = await response.json();
  return result.data;
}

export async function publishPolicy(policyId, payload = {}) {
  const response = await apiFetch(`${API_BASE_URL}/policies/${policyId}/publish`, {
    method: 'POST',
    body: JSON.stringify(payload)
  });
  if (!response.ok) throw new Error(await parseErrorMessage(response));
  const result = await response.json();
  return result.data;
}

export async function getPolicyAuditHistory(policyId) {
  const response = await apiFetch(`${API_BASE_URL}/policies/${policyId}/audit-history`, { method: 'GET' });
  if (!response.ok) throw new Error(await parseErrorMessage(response));
  const result = await response.json();
  return result.data;
}

export async function getPolicyDocuments(policyId) {
  const response = await apiFetch(`${API_BASE_URL}/policies/${policyId}/documents`, { method: 'GET' });
  if (!response.ok) throw new Error(await parseErrorMessage(response));
  const result = await response.json();
  return result.data;
}

export async function uploadPolicyDocument(policyId, file, metadata = {}) {
  const formData = new FormData();
  formData.append('file', file);
  if (metadata.version_id) formData.append('version_id', String(metadata.version_id));
  if (metadata.title) formData.append('title', metadata.title);
  if (metadata.description) formData.append('description', metadata.description);

  const response = await apiFetch(`${API_BASE_URL}/policies/${policyId}/documents`, {
    method: 'POST',
    body: formData
  });
  if (!response.ok) throw new Error(await parseErrorMessage(response));
  const result = await response.json();
  return result.data;
}

export async function downloadPolicyDocument(policyId, docId, fallbackName = 'policy-document') {
  return downloadAuthorizedFile(`${API_BASE_URL}/policies/${policyId}/documents/${docId}/download`, fallbackName);
}

export async function deletePolicyDocument(policyId, docId) {
  const response = await apiFetch(`${API_BASE_URL}/policies/${policyId}/documents/${docId}`, {
    method: 'DELETE'
  });
  if (!response.ok) throw new Error(await parseErrorMessage(response));
  return await response.json();
}
