import { createClient } from '@supabase/supabase-js';

export const BROWSER_AUTH_OPTIONS = Object.freeze({
  auth: Object.freeze({
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
  }),
});

export function createBrowserAuthManager({
  url,
  publishableKey,
  clientFactory = createClient,
} = {}) {
  const trimmedUrl = typeof url === 'string' ? url.trim() : '';
  const trimmedKey = typeof publishableKey === 'string' ? publishableKey.trim() : '';

  const isConfigured = Boolean(trimmedUrl && trimmedKey);
  const client = isConfigured
    ? clientFactory(trimmedUrl, trimmedKey, {
        auth: { ...BROWSER_AUTH_OPTIONS.auth },
      })
    : null;

  let pendingInitPromise = null;

  async function ensureAnonymousSession() {
    if (!client) {
      return {
        status: 'unconfigured',
        session: null,
        error: 'Supabase authentication is not configured.',
      };
    }

    if (pendingInitPromise) {
      return pendingInitPromise;
    }

    pendingInitPromise = (async () => {
      try {
        const { data: sessionData, error: sessionError } = await client.auth.getSession();
        if (sessionError) {
          return {
            status: 'error',
            session: null,
            error: 'Unable to check authentication session.',
          };
        }

        if (sessionData?.session?.access_token) {
          return {
            status: 'authenticated',
            session: sessionData.session,
            error: null,
          };
        }

        const { data: anonData, error: anonError } = await client.auth.signInAnonymously();
        if (anonError || !anonData?.session?.access_token) {
          return {
            status: 'error',
            session: null,
            error: 'Unable to start anonymous session.',
          };
        }

        return {
          status: 'authenticated',
          session: anonData.session,
          error: null,
        };
      } catch {
        return {
          status: 'error',
          session: null,
          error: 'Authentication initialization failed.',
        };
      } finally {
        pendingInitPromise = null;
      }
    })();

    return pendingInitPromise;
  }

  async function getAccessToken({ signal } = {}) {
    if (signal?.aborted) {
      throw signal.reason instanceof Error && signal.reason.name === 'AbortError'
        ? signal.reason
        : new DOMException('The operation was aborted', 'AbortError');
    }

    if (!client) {
      return null;
    }

    try {
      const { data, error } = await client.auth.getSession();
      if (signal?.aborted) {
        throw signal.reason instanceof Error && signal.reason.name === 'AbortError'
          ? signal.reason
          : new DOMException('The operation was aborted', 'AbortError');
      }

      if (!error && data?.session?.access_token) {
        return data.session.access_token;
      }

      const initialized = await ensureAnonymousSession();
      return initialized.session?.access_token ?? null;
    } catch (err) {
      if (err?.name === 'AbortError') {
        throw err;
      }
      return null;
    }
  }

  function subscribeToAuthChanges(onSessionChange) {
    if (!client) {
      return () => {};
    }

    const { data } = client.auth.onAuthStateChange((event, session) => {
      onSessionChange(session ?? null, event);
    });

    return () => {
      data?.subscription?.unsubscribe?.();
    };
  }

  return {
    client,
    isConfigured,
    ensureAnonymousSession,
    getAccessToken,
    subscribeToAuthChanges,
  };
}

const viteEnv = typeof import.meta !== 'undefined' && import.meta.env ? import.meta.env : {};

const browserAuth = createBrowserAuthManager({
  url: viteEnv.VITE_SUPABASE_URL,
  publishableKey: viteEnv.VITE_SUPABASE_PUBLISHABLE_KEY,
});

export const supabase = browserAuth.client;
export const isSupabaseAuthConfigured = browserAuth.isConfigured;
export const ensureAnonymousSession = browserAuth.ensureAnonymousSession;
export const getAccessToken = browserAuth.getAccessToken;
export const subscribeToAuthChanges = browserAuth.subscribeToAuthChanges;
