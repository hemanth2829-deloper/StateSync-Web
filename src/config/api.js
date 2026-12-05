const isLocalHost =
  typeof window !== 'undefined' &&
  (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1');

export const API_URL =
  import.meta.env.VITE_API_URL ||
  (import.meta.env.DEV
    ? '/api'
    : isLocalHost
      ? 'http://localhost:5000/api'
      : 'https://statesync-web-backend.onrender.com/api');

export class ApiError extends Error {
  constructor(message, { status = 0, isNetworkError = false, isAuthError = false, isConflict = false, data = null } = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.isNetworkError = isNetworkError;
    this.isAuthError = isAuthError;
    this.isConflict = isConflict;
    this.data = data;
  }
}

export async function apiRequest(path, { method = 'GET', token = null, body = undefined, signal = undefined } = {}) {
  const headers = {};

  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  let response;
  try {
    response = await fetch(`${API_URL}${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal,
    });
  } catch (err) {
    if (err.name === 'AbortError') {
      throw err;
    }
    throw new ApiError('Network unavailable', { isNetworkError: true });
  }

  let data;
  try {
    data = await response.json();
  } catch {
    data = null;
  }

  if (response.status === 401 || response.status === 403) {
    throw new ApiError(data?.message || 'Session expired. Please login again.', {
      status: response.status,
      isAuthError: true,
      data,
    });
  }

  if (response.status === 409 && data?.conflict) {
    throw new ApiError(data?.message || 'Sync conflict detected', {
      status: 409,
      isConflict: true,
      data,
    });
  }

  if (!response.ok) {
    throw new ApiError(data?.message || `Request failed (${response.status})`, {
      status: response.status,
      data,
    });
  }

  return data;
}
