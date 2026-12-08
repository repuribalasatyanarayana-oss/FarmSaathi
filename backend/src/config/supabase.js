import { createClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { env } from './env.js';

export const SUPABASE_CLIENT_OPTIONS = Object.freeze({
  auth: Object.freeze({
    persistSession: false,
    autoRefreshToken: false,
    detectSessionInUrl: false,
  }),
});

const supabaseUrlSchema = z
  .string()
  .trim()
  .min(1, 'SUPABASE_URL cannot be empty.')
  .url('SUPABASE_URL must be a valid URL.')
  .refine((val) => val.startsWith('https://') || val.startsWith('http://'), {
    message: 'SUPABASE_URL must use http or https.',
  });

const nonEmptyKeySchema = z.string().trim().min(1, 'Key cannot be empty.');

export function sanitizeSupabaseError(error, secrets = []) {
  let message =
    typeof error?.message === 'string' && error.message.trim()
      ? error.message
      : 'Supabase client error.';

  const secretList = Array.isArray(secrets) ? secrets : [secrets];
  for (const secret of secretList) {
    if (secret && typeof secret === 'string') {
      message = message.split(secret).join('[REDACTED]');
    }
  }

  message = message
    .replace(/sb_(secret|publishable)_[A-Za-z0-9_-]+/g, '[REDACTED]')
    .replace(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, '[REDACTED]')
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED]')
    .replace(/(apikey|api_?key|secret|token|password|authorization)=([^&\s]+)/gi, '$1=[REDACTED]')
    .replace(/[\r\n]+/g, ' ')
    .slice(0, 200);

  const sanitized = new Error(message);
  sanitized.statusCode =
    Number.isInteger(error?.statusCode) && error.statusCode >= 400 && error.statusCode < 600
      ? error.statusCode
      : 500;
  return sanitized;
}

export function createSupabaseClient({
  url = env.SUPABASE_URL,
  secretKey = env.SUPABASE_SECRET_KEY,
  clientFactory = createClient,
} = {}) {
  const hasUrl = typeof url === 'string' && url.trim().length > 0;
  const hasKey = typeof secretKey === 'string' && secretKey.trim().length > 0;

  if (!hasUrl && !hasKey) {
    return null;
  }

  if (!hasUrl || !hasKey) {
    const err = new Error('Both SUPABASE_URL and SUPABASE_SECRET_KEY must be provided together.');
    err.statusCode = 500;
    throw err;
  }

  const parsedUrl = supabaseUrlSchema.safeParse(url);
  if (!parsedUrl.success) {
    const err = new Error('Invalid SUPABASE_URL configuration.');
    err.statusCode = 500;
    throw err;
  }

  const parsedKey = nonEmptyKeySchema.safeParse(secretKey);
  if (!parsedKey.success) {
    const err = new Error('Invalid SUPABASE_SECRET_KEY configuration.');
    err.statusCode = 500;
    throw err;
  }

  try {
    return clientFactory(parsedUrl.data, parsedKey.data, {
      auth: { ...SUPABASE_CLIENT_OPTIONS.auth },
    });
  } catch (error) {
    throw sanitizeSupabaseError(error, [parsedKey.data]);
  }
}

export function createUserSupabaseClient(
  accessToken,
  {
    url = env.SUPABASE_URL,
    publishableKey = env.SUPABASE_PUBLISHABLE_KEY,
    clientFactory = createClient,
  } = {},
) {
  const parsedToken = nonEmptyKeySchema.safeParse(accessToken);
  if (!parsedToken.success) {
    const err = new Error('Valid authentication access token is required.');
    err.statusCode = 401;
    throw err;
  }

  const hasUrl = typeof url === 'string' && url.trim().length > 0;
  const hasPublishableKey = typeof publishableKey === 'string' && publishableKey.trim().length > 0;

  if (!hasUrl || !hasPublishableKey) {
    const err = new Error('Supabase user-scoped client is not configured on the backend.');
    err.statusCode = 503;
    throw err;
  }

  const parsedUrl = supabaseUrlSchema.safeParse(url);
  if (!parsedUrl.success) {
    const err = new Error('Invalid SUPABASE_URL configuration.');
    err.statusCode = 500;
    throw err;
  }

  const parsedKey = nonEmptyKeySchema.safeParse(publishableKey);
  if (!parsedKey.success) {
    const err = new Error('Invalid SUPABASE_PUBLISHABLE_KEY configuration.');
    err.statusCode = 500;
    throw err;
  }

  try {
    return clientFactory(parsedUrl.data, parsedKey.data, {
      global: {
        headers: {
          Authorization: `Bearer ${parsedToken.data}`,
        },
      },
      auth: { ...SUPABASE_CLIENT_OPTIONS.auth },
    });
  } catch (error) {
    throw sanitizeSupabaseError(error, [parsedKey.data, parsedToken.data]);
  }
}

export const supabase = createSupabaseClient();
export const isSupabaseConfigured = Boolean(supabase);

export async function verifySupabaseAccessToken(accessToken, { client = supabase } = {}) {
  const parsedToken = nonEmptyKeySchema.safeParse(accessToken);
  if (!parsedToken.success) {
    const err = new Error('Invalid or missing authentication token.');
    err.statusCode = 401;
    throw err;
  }

  if (!client) {
    const err = new Error('Authentication service is not configured on the backend.');
    err.statusCode = 503;
    throw err;
  }

  try {
    const { data, error } = await client.auth.getUser(parsedToken.data);
    if (error || !data?.user?.id) {
      const authError = new Error('Invalid or expired authentication token.');
      authError.statusCode = 401;
      throw authError;
    }
    return data.user;
  } catch (error) {
    if (error?.statusCode === 401 || error?.statusCode === 503) {
      throw error;
    }
    const authError = new Error('Invalid or expired authentication token.');
    authError.statusCode = 401;
    throw authError;
  }
}

export function getSupabaseClient() {
  return supabase;
}

export function requireSupabaseClient() {
  if (!supabase) {
    const err = new Error('Supabase is not configured on the backend.');
    err.statusCode = 503;
    throw err;
  }
  return supabase;
}
