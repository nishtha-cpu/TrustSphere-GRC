import { apiFetch } from './apiClient';

/**
 * Service to handle Audit Management API network calls (JWT Authenticated)
 */

const API_BASE_URL = '/api/audits';

export async function getAudits() {
  const response = await apiFetch(API_BASE_URL, { method: 'GET' });

  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new Error(errorData.error || `HTTP error! Status: ${response.status}`);
  }

  const result = await response.json();
  return result.data;
}

export async function getAuditById(id) {
  const response = await apiFetch(`${API_BASE_URL}/${id}`, { method: 'GET' });

  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new Error(errorData.error || `HTTP error! Status: ${response.status}`);
  }

  const result = await response.json();
  return result.data;
}

export async function createAudit(auditData) {
  const response = await apiFetch(API_BASE_URL, {
    method: 'POST',
    body: JSON.stringify(auditData)
  });

  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new Error(errorData.error || `HTTP error! Status: ${response.status}`);
  }

  const result = await response.json();
  return result.data;
}

export async function updateAudit(id, auditData) {
  const response = await apiFetch(`${API_BASE_URL}/${id}`, {
    method: 'PUT',
    body: JSON.stringify(auditData)
  });

  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new Error(errorData.error || `HTTP error! Status: ${response.status}`);
  }

  const result = await response.json();
  return result.data;
}

export async function deleteAudit(id) {
  const response = await apiFetch(`${API_BASE_URL}/${id}`, {
    method: 'DELETE'
  });

  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new Error(errorData.error || `HTTP error! Status: ${response.status}`);
  }

  const result = await response.json();
  return result;
}

export async function getUsers() {
  try {
    const response = await apiFetch('/api/users', { method: 'GET' });
    if (response.ok) {
      const result = await response.json();
      if (Array.isArray(result.data)) {
        return result.data.map((u) => ({
          id: u.id,
          name: [u.first_name, u.last_name].filter(Boolean).join(' ') || u.email,
          email: u.email,
        }));
      }
    }
  } catch {
    // Fall back to authenticated session user when /api/users is forbidden/unavailable
  }

  try {
    const rawUser = sessionStorage.getItem('trustsphere_user');
    if (rawUser) {
      const u = JSON.parse(rawUser);
      const id = u?.id ?? u?.userId;
      if (id) {
        return [
          {
            id,
            name: [u.first_name, u.last_name].filter(Boolean).join(' ') || u.email,
            email: u.email,
          },
        ];
      }
    }
  } catch {
    return [];
  }

  return [];
}
