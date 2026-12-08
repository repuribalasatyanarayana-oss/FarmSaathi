import { isIP } from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { z } from 'zod';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const isIsolatedTestRun =
  Boolean(process.env.NODE_TEST_CONTEXT) && process.env.RUN_LIVE_TESTS !== '1';
if (!isIsolatedTestRun && process.env.DOTENV_DISABLED !== '1') {
  dotenv.config({ path: path.resolve(__dirname, '../../.env') });
}

const TRUST_PROXY_PRESETS = new Set(['loopback', 'linklocal', 'uniquelocal']);

function isValidCidr(value) {
  const parts = value.split('/');
  if (parts.length !== 2) {
    return false;
  }
  const [ip, prefixStr] = parts;
  const ipVersion = isIP(ip);
  if (ipVersion === 0 || !/^\d+$/.test(prefixStr)) {
    return false;
  }
  const prefix = Number(prefixStr);
  return ipVersion === 4 ? prefix >= 0 && prefix <= 32 : prefix >= 0 && prefix <= 128;
}

function parseTrustProxy(rawValue) {
  const value = String(rawValue ?? 'false').trim();
  const lower = value.toLowerCase();

  if (lower === 'false' || lower === '0' || lower === '') {
    return { ok: true, value: false };
  }

  if (lower === 'true') {
    return {
      ok: false,
      error:
        'TRUST_PROXY=true is insecure because clients can spoof X-Forwarded-For; use a hop count (e.g., 1) or a trusted subnet/preset.',
    };
  }

  if (/^\d+$/.test(value)) {
    const hops = Number(value);
    if (hops >= 1 && hops <= 10) {
      return { ok: true, value: hops };
    }
    return {
      ok: false,
      error: 'TRUST_PROXY hop count must be an integer between 1 and 10.',
    };
  }

  const entries = value
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean);

  if (entries.length === 0) {
    return { ok: false, error: 'TRUST_PROXY cannot be empty.' };
  }

  const allValid = entries.every(
    (entry) => TRUST_PROXY_PRESETS.has(entry.toLowerCase()) || isIP(entry) !== 0 || isValidCidr(entry),
  );

  if (!allValid) {
    return {
      ok: false,
      error:
        'TRUST_PROXY must be false, a hop count (1-10), or comma-separated IP/CIDR/presets (loopback, linklocal, uniquelocal).',
    };
  }

  return {
    ok: true,
    value: entries.length === 1 ? entries[0] : entries,
  };
}

const optionalNonEmptyString = (name) =>
  z
    .string()
    .trim()
    .min(1, `${name} cannot be empty when provided`)
    .optional();

const envSchema = z
  .object({
    PORT: z.coerce.number().int().positive().default(5000),
    NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
    FRONTEND_URL: z
      .string()
      .trim()
      .min(1, 'FRONTEND_URL cannot be empty')
      .default('http://localhost:5173,http://localhost:4173'),
    GEMINI_API_KEY: optionalNonEmptyString('GEMINI_API_KEY'),
    GEMINI_MODEL: z.string().trim().min(1).default('gemini-3.5-flash-lite'),
    SUPABASE_URL: z
      .string()
      .trim()
      .min(1, 'SUPABASE_URL cannot be empty when provided')
      .url('SUPABASE_URL must be a valid URL')
      .refine((val) => val.startsWith('https://') || val.startsWith('http://'), {
        message: 'SUPABASE_URL must use http or https',
      })
      .optional(),
    SUPABASE_SECRET_KEY: optionalNonEmptyString('SUPABASE_SECRET_KEY'),
    SUPABASE_PUBLISHABLE_KEY: optionalNonEmptyString('SUPABASE_PUBLISHABLE_KEY'),
    OPEN_METEO_BASE_URL: z.string().url().default('https://api.open-meteo.com/v1'),
    OPEN_METEO_GEOCODING_URL: z.string().url().default('https://geocoding-api.open-meteo.com/v1'),
    AGENT_RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(15 * 60 * 1000),
    AGENT_RATE_LIMIT_MAX: z.coerce.number().int().positive().optional(),
    AGENT_TIMEOUT_MS: z.coerce.number().int().min(1000).max(120_000).default(40_000),
    IMAGE_AGENT_TIMEOUT_MS: z.coerce.number().int().min(1000).max(120_000).default(60_000),
    TRUST_PROXY: z
      .string()
      .optional()
      .default('false')
      .superRefine((val, ctx) => {
        const result = parseTrustProxy(val);
        if (!result.ok) {
          ctx.addIssue({ code: z.ZodIssueCode.custom, message: result.error });
        }
      })
      .transform((val) => parseTrustProxy(val).value),
  })
  .superRefine((data, ctx) => {
    const hasAnySupabase = Boolean(
      data.SUPABASE_URL || data.SUPABASE_SECRET_KEY || data.SUPABASE_PUBLISHABLE_KEY,
    );
    if (!hasAnySupabase) {
      return;
    }

    if (!data.SUPABASE_URL) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['SUPABASE_URL'],
        message: 'SUPABASE_URL is required when Supabase is configured.',
      });
    }
    if (!data.SUPABASE_SECRET_KEY) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['SUPABASE_SECRET_KEY'],
        message: 'SUPABASE_SECRET_KEY is required when Supabase is configured.',
      });
    }
    if (!data.SUPABASE_PUBLISHABLE_KEY) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['SUPABASE_PUBLISHABLE_KEY'],
        message: 'SUPABASE_PUBLISHABLE_KEY is required when Supabase is configured.',
      });
    }
  });

export function parseEnv(rawEnv) {
  const parsed = envSchema.safeParse(rawEnv);

  if (!parsed.success) {
    return {
      ok: false,
      errors: parsed.error.flatten().fieldErrors,
    };
  }

  const allowedOrigins = parsed.data.FRONTEND_URL.split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

  const originSchema = z.array(z.string().url()).min(1);
  const parsedOrigins = originSchema.safeParse(allowedOrigins);

  if (!parsedOrigins.success) {
    return {
      ok: false,
      errors: parsedOrigins.error.flatten(),
    };
  }

  return {
    ok: true,
    data: {
      ...parsed.data,
      allowedOrigins: parsedOrigins.data,
    },
  };
}

const initialResult = parseEnv(process.env);

if (!initialResult.ok) {
  console.error('Invalid environment configuration:', initialResult.errors);
  process.exit(1);
}

export const env = initialResult.data;
