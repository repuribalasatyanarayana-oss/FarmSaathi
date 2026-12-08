import { buildApiUrl } from './apiBase.js';
import { getAccessToken } from './supabaseClient.js';

export class AuthRequiredError extends Error {
  constructor(message = 'Authentication required.') {
    super(message);
    this.name = 'AuthRequiredError';
    this.code = 'AUTH_REQUIRED';
  }
}

function createAbortError(signal) {
  if (signal?.reason instanceof Error && signal.reason.name === 'AbortError') {
    return signal.reason;
  }
  return new DOMException('The operation was aborted', 'AbortError');
}

function throwIfAborted(signal) {
  if (signal?.aborted) {
    throw createAbortError(signal);
  }
}

function sanitizeTokenProviderError(err) {
  if (err?.name === 'AbortError') {
    return err;
  }
  const rawMessage = typeof err?.message === 'string' && err.message.trim()
    ? err.message
    : 'Unable to obtain authentication token.';
  const sanitizedMessage = rawMessage
    .replace(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, '[REDACTED]')
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED]')
    .replace(/sb_(secret|publishable)_[A-Za-z0-9_-]+/g, '[REDACTED]');

  if (err instanceof Error && sanitizedMessage === err.message) {
    return err;
  }
  const safeError = new Error(sanitizedMessage);
  if (err?.code) {
    safeError.code = err.code;
  }
  return safeError;
}

async function resolveAccessToken(tokenProvider, signal) {
  throwIfAborted(signal);

  let tokenPromise;
  try {
    tokenPromise = Promise.resolve(tokenProvider({ signal }));
  } catch (err) {
    throw sanitizeTokenProviderError(err);
  }

  if (!signal) {
    try {
      return await tokenPromise;
    } catch (err) {
      throw sanitizeTokenProviderError(err);
    }
  }

  // Prevent unhandled rejection if abort settles the race before tokenPromise rejects
  tokenPromise.catch(() => {});

  let onAbort;
  const abortPromise = new Promise((_resolve, reject) => {
    if (signal.aborted) {
      reject(createAbortError(signal));
      return;
    }
    onAbort = () => reject(createAbortError(signal));
    signal.addEventListener('abort', onAbort, { once: true });
  });

  try {
    const token = await Promise.race([tokenPromise, abortPromise]);
    throwIfAborted(signal);
    return token;
  } catch (err) {
    if (err?.name === 'AbortError') {
      throw err;
    }
    throw sanitizeTokenProviderError(err);
  } finally {
    if (onAbort) {
      signal.removeEventListener('abort', onAbort);
    }
  }
}

export async function authorizedJsonRequest(
  path,
  {
    method = 'GET',
    body,
    signal,
    requireAuth = false,
    tokenProvider = getAccessToken,
  } = {},
) {
  throwIfAborted(signal);

  const rawToken = await resolveAccessToken(tokenProvider, signal);
  const accessToken = typeof rawToken === 'string' ? rawToken.trim() : '';

  throwIfAborted(signal);

  if (requireAuth && !accessToken) {
    throw new AuthRequiredError();
  }

  const headers = {};
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (accessToken) {
    headers.Authorization = `Bearer ${accessToken}`;
  }

  const response = await fetch(buildApiUrl(path), {
    method,
    headers,
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    signal,
  });

  let payload = null;
  try {
    payload = await response.json();
  } catch {
    throw new Error(`Request failed with status ${response.status}.`);
  }

  if (!response.ok) {
    if (response.status === 401) {
      throw new AuthRequiredError(payload?.message || 'Authentication required.');
    }
    const details = payload?.details
      ? Object.values(payload.details).flat().join(' ')
      : '';
    throw new Error(
      [payload?.message || `Request failed (${response.status}).`, details]
        .filter(Boolean)
        .join(' '),
    );
  }

  return payload;
}
