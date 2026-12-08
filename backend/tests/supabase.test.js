import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import { parseEnv } from '../src/config/env.js';
import {
  createSupabaseClient,
  createUserSupabaseClient,
  sanitizeSupabaseError,
  SUPABASE_CLIENT_OPTIONS,
  verifySupabaseAccessToken,
} from '../src/config/supabase.js';
import { queryFarmingAgent } from '../../frontend/src/services/agentApi.js';
import { createBrowserAuthManager } from '../../frontend/src/services/supabaseClient.js';

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

const MOCK_URL = 'https://mock-project.supabase.co';
const MOCK_SECRET = 'sb_secret_mock_only_12345';
const MOCK_PUBLISHABLE = 'sb_publishable_mock_only_67890';

describe('Supabase environment & admin client initialization', () => {
  it('disables Supabase cleanly when all three variables are absent', () => {
    const envResult = parseEnv({});
    assert.equal(envResult.ok, true);
    assert.equal(envResult.data.SUPABASE_URL, undefined);
    assert.equal(envResult.data.SUPABASE_SECRET_KEY, undefined);
    assert.equal(envResult.data.SUPABASE_PUBLISHABLE_KEY, undefined);

    const client = createSupabaseClient({ url: undefined, secretKey: undefined });
    assert.equal(client, null);
  });

  it('rejects configuration when only a subset of Supabase variables is supplied', () => {
    const onlyUrl = parseEnv({ SUPABASE_URL: MOCK_URL });
    assert.equal(onlyUrl.ok, false);
    assert.ok(onlyUrl.errors?.SUPABASE_SECRET_KEY);
    assert.ok(onlyUrl.errors?.SUPABASE_PUBLISHABLE_KEY);

    const onlySecret = parseEnv({ SUPABASE_SECRET_KEY: MOCK_SECRET });
    assert.equal(onlySecret.ok, false);
    assert.ok(onlySecret.errors?.SUPABASE_URL);
    assert.ok(onlySecret.errors?.SUPABASE_PUBLISHABLE_KEY);

    const missingPublishable = parseEnv({
      SUPABASE_URL: MOCK_URL,
      SUPABASE_SECRET_KEY: MOCK_SECRET,
    });
    assert.equal(missingPublishable.ok, false);
    assert.ok(missingPublishable.errors?.SUPABASE_PUBLISHABLE_KEY);

    assert.throws(
      () => createSupabaseClient({ url: MOCK_URL, secretKey: undefined }),
      /Both SUPABASE_URL and SUPABASE_SECRET_KEY must be provided together/,
    );
  });

  it('rejects invalid Supabase URLs', () => {
    const badScheme = parseEnv({
      SUPABASE_URL: 'ftp://mock-project.supabase.co',
      SUPABASE_SECRET_KEY: MOCK_SECRET,
      SUPABASE_PUBLISHABLE_KEY: MOCK_PUBLISHABLE,
    });
    assert.equal(badScheme.ok, false);
    assert.ok(badScheme.errors?.SUPABASE_URL);

    const notAUrl = parseEnv({
      SUPABASE_URL: 'not-a-valid-url',
      SUPABASE_SECRET_KEY: MOCK_SECRET,
      SUPABASE_PUBLISHABLE_KEY: MOCK_PUBLISHABLE,
    });
    assert.equal(notAUrl.ok, false);
    assert.ok(notAUrl.errors?.SUPABASE_URL);
  });

  it('initializes privileged admin client with valid mock configuration', () => {
    const envResult = parseEnv({
      SUPABASE_URL: MOCK_URL,
      SUPABASE_SECRET_KEY: MOCK_SECRET,
      SUPABASE_PUBLISHABLE_KEY: MOCK_PUBLISHABLE,
    });
    assert.equal(envResult.ok, true);

    const client = createSupabaseClient({
      url: envResult.data.SUPABASE_URL,
      secretKey: envResult.data.SUPABASE_SECRET_KEY,
    });

    assert.ok(client);
    assert.equal(typeof client.from, 'function');
    assert.equal(typeof client.auth, 'object');
  });

  it('disables auth persistence, auto refresh, and URL session detection', () => {
    let capturedOptions = null;
    const mockFactory = (_url, _key, options) => {
      capturedOptions = options;
      return { mockClient: true };
    };

    const result = createSupabaseClient({
      url: MOCK_URL,
      secretKey: MOCK_SECRET,
      clientFactory: mockFactory,
    });

    assert.deepEqual(result, { mockClient: true });
    assert.deepEqual(capturedOptions, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
    });
    assert.deepEqual(SUPABASE_CLIENT_OPTIONS.auth, {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    });
  });

  it('sanitizes errors and never exposes secret keys, publishable keys, or tokens', () => {
    const fakeJwt = 'eyJhbGciOiJIUzI1NiJ9.eyJyb2xlIjoic2VydmljZV9yb2xlIn0.sig123';
    const rawError = new Error(
      `Failed init with key=${MOCK_SECRET} pub=${MOCK_PUBLISHABLE} Bearer ${fakeJwt}`,
    );

    const sanitized = sanitizeSupabaseError(rawError, [MOCK_SECRET, MOCK_PUBLISHABLE]);
    assert.ok(!sanitized.message.includes(MOCK_SECRET));
    assert.ok(!sanitized.message.includes(MOCK_PUBLISHABLE));
    assert.ok(!sanitized.message.includes(fakeJwt));
    assert.match(sanitized.message, /\[REDACTED\]/);
  });
});

describe('User-scoped Supabase client & JWT verification', () => {
  it('uses SUPABASE_PUBLISHABLE_KEY (never secret key) and forwards request access token', () => {
    const calls = [];
    const mockFactory = (url, key, options) => {
      const instance = { url, key, options };
      calls.push(instance);
      return instance;
    };

    const clientA = createUserSupabaseClient('user-jwt-token-A', {
      url: MOCK_URL,
      publishableKey: MOCK_PUBLISHABLE,
      clientFactory: mockFactory,
    });
    const clientB = createUserSupabaseClient('user-jwt-token-B', {
      url: MOCK_URL,
      publishableKey: MOCK_PUBLISHABLE,
      clientFactory: mockFactory,
    });

    assert.notEqual(clientA, clientB);
    assert.equal(calls.length, 2);
    assert.equal(clientA.key, MOCK_PUBLISHABLE);
    assert.notEqual(clientA.key, MOCK_SECRET);
    assert.equal(clientA.options.global.headers.Authorization, 'Bearer user-jwt-token-A');
    assert.equal(clientB.options.global.headers.Authorization, 'Bearer user-jwt-token-B');
    assert.deepEqual(clientA.options.auth, {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    });
  });

  it('verifies tokens via Supabase Auth getUser and rejects invalid or expired tokens', async () => {
    const validClient = {
      auth: {
        async getUser(token) {
          if (token === 'valid-anon-jwt') {
            return { data: { user: { id: 'user-uuid-1', is_anonymous: true } }, error: null };
          }
          return { data: { user: null }, error: { message: 'Token expired' } };
        },
      },
    };

    const verifiedUser = await verifySupabaseAccessToken('valid-anon-jwt', { client: validClient });
    assert.equal(verifiedUser.id, 'user-uuid-1');

    await assert.rejects(
      () => verifySupabaseAccessToken('expired-jwt', { client: validClient }),
      (err) => err?.statusCode === 401 && /Invalid or expired/i.test(err.message),
    );

    await assert.rejects(
      () => verifySupabaseAccessToken('', { client: validClient }),
      (err) => err?.statusCode === 401,
    );
  });
});

describe('Frontend browser anonymous authentication manager', () => {
  it('handles missing frontend configuration safely without crashing', async () => {
    const manager = createBrowserAuthManager({ url: undefined, publishableKey: undefined });
    assert.equal(manager.isConfigured, false);
    assert.equal(manager.client, null);

    const initResult = await manager.ensureAnonymousSession();
    assert.equal(initResult.status, 'unconfigured');
    assert.equal(initResult.session, null);

    const token = await manager.getAccessToken();
    assert.equal(token, null);
  });

  it('reuses existing session when present without calling signInAnonymously', async () => {
    let anonCalls = 0;
    const manager = createBrowserAuthManager({
      url: MOCK_URL,
      publishableKey: MOCK_PUBLISHABLE,
      clientFactory: () => ({
        auth: {
          async getSession() {
            return { data: { session: { access_token: 'existing-session-jwt' } }, error: null };
          },
          async signInAnonymously() {
            anonCalls += 1;
            return { data: { session: { access_token: 'new-anon-jwt' } }, error: null };
          },
          onAuthStateChange() {
            return { data: { subscription: { unsubscribe() {} } } };
          },
        },
      }),
    });

    const result = await manager.ensureAnonymousSession();
    assert.equal(result.status, 'authenticated');
    assert.equal(anonCalls, 0);
    assert.equal(await manager.getAccessToken(), 'existing-session-jwt');
  });

  it('deduplicates concurrent signInAnonymously calls during initialization', async () => {
    let anonCalls = 0;
    const manager = createBrowserAuthManager({
      url: MOCK_URL,
      publishableKey: MOCK_PUBLISHABLE,
      clientFactory: () => ({
        auth: {
          async getSession() {
            return { data: { session: null }, error: null };
          },
          async signInAnonymously() {
            anonCalls += 1;
            await new Promise((r) => setTimeout(r, 20));
            return { data: { session: { access_token: 'anon-jwt-1' } }, error: null };
          },
          onAuthStateChange() {
            return { data: { subscription: { unsubscribe() {} } } };
          },
        },
      }),
    });

    const [r1, r2] = await Promise.all([
      manager.ensureAnonymousSession(),
      manager.ensureAnonymousSession(),
    ]);

    assert.equal(anonCalls, 1);
    assert.equal(r1.status, 'authenticated');
    assert.equal(r2.status, 'authenticated');
    assert.equal(r1.session.access_token, 'anon-jwt-1');
  });

  it('attaches Authorization Bearer header in queryFarmingAgent when access token is available', async () => {
    let capturedHeaders = null;
    globalThis.fetch = async (_url, init) => {
      capturedHeaders = init.headers;
      return new Response(JSON.stringify({ status: 'ok', answer: 'ok', language: 'en', trace: {} }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    };

    await queryFarmingAgent({
      question: 'Check paddy water management',
      language: 'en',
      tokenProvider: async () => 'frontend-anon-jwt',
    });

    assert.equal(capturedHeaders.Authorization, 'Bearer frontend-anon-jwt');
  });
});
