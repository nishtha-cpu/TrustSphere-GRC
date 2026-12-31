/**
 * Centralized API Client with automatic Bearer token injection and 401 handling
 */

export function getStoredToken() {
  return sessionStorage.getItem('trustsphere_token');
}

export function setStoredSession(token, user) {
  sessionStorage.setItem('trustsphere_token', token);
  sessionStorage.setItem('trustsphere_user', JSON.stringify(user));
}

export function clearStoredSession() {
  sessionStorage.removeItem('trustsphere_token');
  sessionStorage.removeItem('trustsphere_user');
}

export async function apiFetch(url, options = {}) {
  const token = getStoredToken();
  const isFormData = typeof FormData !== 'undefined' && options.body instanceof FormData;

  const headers = {
    ...(isFormData ? {} : { 'Content-Type': 'application/json' }),
    ...(options.headers || {})
  };

  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  const config = {
    ...options,
    headers
  };

  try {
    const response = await fetch(url, config);

    if (response.status === 401 && !url.includes('/api/auth/login')) {
      clearStoredSession();
      // Dispatch event to notify AuthContext to clear state without page reload loop
      window.dispatchEvent(new CustomEvent('auth_unauthorized'));
    }

    return response;
  } catch (error) {
    console.error(`API Fetch Error [${url}]:`, error);
    throw error;
  }
}

export async function downloadAuthorizedFile(url, fallbackFilename = 'download') {
  const response = await apiFetch(url, { method: 'GET' });
  if (!response.ok) {
    const errBody = await response.json().catch(() => ({}));
    throw new Error(errBody.error || errBody.message || `Download failed (HTTP ${response.status})`);
  }
  const blob = await response.blob();
  const disposition = response.headers.get('content-disposition') || '';
  const match = /filename="?([^";]+)"?/i.exec(disposition);
  const filename = match ? match[1] : fallbackFilename;

  const objectUrl = window.URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = objectUrl;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.URL.revokeObjectURL(objectUrl);
  return { filename };
}
