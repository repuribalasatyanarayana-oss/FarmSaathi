import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { afterEach, describe, it } from 'node:test';
import { createApp } from '../src/app.js';
import { createAuthMiddleware, extractBearerToken } from '../src/middleware/auth.js';
import { createAgentRouter } from '../src/routes/agentRoutes.js';
import {
  callGeminiWithRetry,
  isRetryableGeminiError,
  runFarmingAgent,
} from '../src/services/geminiAgent.js';
import { executeRegisteredTool } from '../src/tools/registry.js';
import { runWeatherTool } from '../src/tools/weatherTool.js';

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

function createMockAuthMiddleware(user = { id: 'mock-farmer-1', is_anonymous: true }) {
  return (req, _res, next) => {
    req.user = user;
    req.accessToken = 'mock-bearer-token';
    next();
  };
}

async function startTestServer(appOptions = {}) {
  const resolvedOptions =
    appOptions.authMiddleware || appOptions.verifyToken || appOptions.useRealAuth
      ? appOptions
      : { ...appOptions, authMiddleware: createMockAuthMiddleware() };

  const app = createApp(resolvedOptions);
  const server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  const { port } = server.address();
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

describe('FarmSaathi tool registry & Zod validation', () => {
  it('rejects unknown tool calls', async () => {
    const result = await executeRegisteredTool('nonexistent_tool', { foo: 'bar' });
    assert.equal(result.ok, false);
    assert.match(result.error, /Unknown tool/i);
  });

  it('rejects invalid weather tool arguments with Zod details', async () => {
    const result = await executeRegisteredTool('get_weather_intelligence', {
      location: 'G',
      days: 99,
    });
    assert.equal(result.ok, false);
    assert.equal(result.error, 'Invalid tool arguments.');
    assert.ok(result.details?.location);
    assert.ok(result.details?.days);
  });

  it('rejects invalid knowledge tool arguments with Zod details', async () => {
    const result = await executeRegisteredTool('search_agricultural_knowledge', {
      query: 'a',
    });
    assert.equal(result.ok, false);
    assert.equal(result.error, 'Invalid tool arguments.');
    assert.ok(result.details?.query);
  });
});

describe('Weather tool (mocked fetch)', () => {
  it('handles location not found cleanly', async () => {
    globalThis.fetch = async () =>
      new Response(JSON.stringify({ results: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });

    const result = await runWeatherTool({ location: 'AtlantisVillage999', days: 3 });
    assert.equal(result.found, false);
    assert.match(result.message, /Could not resolve location/i);
  });

  it('propagates HTTP error from Open-Meteo cleanly', async () => {
    globalThis.fetch = async () => new Response('Service Unavailable', { status: 503 });

    await assert.rejects(
      () => runWeatherTool({ location: 'Guntur', days: 3 }),
      /HTTP 503/,
    );
  });

  it('propagates network failure cleanly', async () => {
    globalThis.fetch = async () => {
      throw new TypeError('fetch failed');
    };

    await assert.rejects(
      () => runWeatherTool({ location: 'Warangal', days: 3 }),
      /fetch failed/,
    );
  });
});

describe('Agricultural knowledge tool accuracy & multilingual keywords', () => {
  it('returns relevant sourced matches for English crop queries', async () => {
    const result = await executeRegisteredTool('search_agricultural_knowledge', {
      query: 'chilli leaf curl thrips',
      crop: 'chilli',
    });
    assert.equal(result.ok, true);
    assert.equal(result.data.found, true);
    assert.ok(result.data.matches.length >= 1);
    assert.equal(result.data.matches[0].sourceUrl, 'https://www.iihr.res.in/');
  });

  it('returns relevant matches for Telugu crop and topic keywords including inflections', async () => {
    const result = await executeRegisteredTool('search_agricultural_knowledge', {
      query: 'వరిలో నీటి యాజమాన్యం',
    });
    assert.equal(result.ok, true);
    assert.equal(result.data.found, true);
    assert.ok(result.data.matches.some((m) => m.id === 'paddy-water-management-ap-tg'));
  });

  it('returns relevant matches for Hindi crop and topic keywords', async () => {
    const result = await executeRegisteredTool('search_agricultural_knowledge', {
      query: 'कपास में गुलाबी सुंडी',
    });
    assert.equal(result.ok, true);
    assert.equal(result.data.found, true);
    assert.ok(result.data.matches.some((m) => m.id === 'cotton-pink-bollworm-ipm-ap-tg'));
  });

  it('returns found: false for unsupported crop "tomato blight"', async () => {
    const result = await executeRegisteredTool('search_agricultural_knowledge', {
      query: 'tomato blight',
    });
    assert.equal(result.ok, true);
    assert.equal(result.data.found, false);
    assert.deepEqual(result.data.matches, []);
  });

  it('does not return unrelated cotton matches for "rice rain"', async () => {
    const result = await executeRegisteredTool('search_agricultural_knowledge', {
      query: 'rice rain',
    });
    assert.equal(result.ok, true);
    assert.equal(result.data.found, true);
    assert.ok(result.data.matches.some((m) => m.crops.includes('rice') || m.crops.includes('paddy')));
    assert.equal(
      result.data.matches.some((m) => m.crops.includes('cotton')),
      false,
    );
  });

  it('returns relevant paddy IPM result for "paddy sheath blight"', async () => {
    const result = await executeRegisteredTool('search_agricultural_knowledge', {
      query: 'paddy sheath blight',
    });
    assert.equal(result.ok, true);
    assert.equal(result.data.found, true);
    assert.equal(result.data.matches[0].id, 'paddy-ipm-monitoring-ap-tg');
  });

  it('returns only general weather guidance for general weather queries', async () => {
    const result = await executeRegisteredTool('search_agricultural_knowledge', {
      query: 'rain and wind spraying weather advisory',
    });
    assert.equal(result.ok, true);
    assert.equal(result.data.found, true);
    assert.equal(result.data.matches.length, 1);
    assert.equal(result.data.matches[0].id, 'weather-spray-irrigation-safety-ap-tg');
  });

  it('returns found: false for unrelated queries with stopwords ("apples in Kashmir")', async () => {
    const result = await executeRegisteredTool('search_agricultural_knowledge', {
      query: 'can I grow apples in Kashmir or bake chocolate cake',
    });
    assert.equal(result.ok, true);
    assert.equal(result.data.found, false);
    assert.deepEqual(result.data.matches, []);
  });
});

describe('Agent API routes, language selection, rate limiting & sanitized errors', () => {
  it('rejects invalid agent request payloads with HTTP 400', async () => {
    const { baseUrl, close } = await startTestServer();
    try {
      const res = await fetch(`${baseUrl}/api/agent/query`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question: 'x', language: 'fr' }),
      });
      assert.equal(res.status, 400);
      const body = await res.json();
      assert.equal(body.status, 'error');
      assert.ok(body.details?.question);
      assert.ok(body.details?.language);
    } finally {
      await close();
    }
  });

  for (const lang of ['en', 'hi', 'te']) {
    it(`executes agent loop and returns trace for language "${lang}" with mocked Gemini`, async () => {
      let callCount = 0;
      const mockAiClient = {
        models: {
          async generateContent() {
            callCount += 1;
            if (callCount === 1) {
              return {
                text: JSON.stringify({
                  goal: `Answer in ${lang}`,
                  steps: ['Search curated agricultural knowledge'],
                  expectedTools: ['search_agricultural_knowledge'],
                }),
              };
            }
            if (callCount === 2) {
              return {
                candidates: [
                  {
                    content: {
                      role: 'model',
                      parts: [
                        {
                          functionCall: {
                            id: 'call-1',
                            name: 'search_agricultural_knowledge',
                            args: { query: 'groundnut pegging gypsum', crop: 'groundnut' },
                          },
                        },
                      ],
                    },
                  },
                ],
                functionCalls: [
                  {
                    id: 'call-1',
                    name: 'search_agricultural_knowledge',
                    args: { query: 'groundnut pegging gypsum', crop: 'groundnut' },
                  },
                ],
              };
            }
            return {
              candidates: [
                {
                  content: {
                    role: 'model',
                    parts: [{ text: `Mocked response in ${lang} grounded in ICAR-IIGR.` }],
                  },
                },
              ],
              functionCalls: [],
              text: `Mocked response in ${lang} grounded in ICAR-IIGR.`,
            };
          },
        },
      };

      const { baseUrl, close } = await startTestServer({
        agentRunner: (input) => runFarmingAgent(input, { aiClient: mockAiClient }),
      });

      try {
        const res = await fetch(`${baseUrl}/api/agent/query`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            question: 'When should gypsum be applied to groundnut?',
            language: lang,
          }),
        });
        assert.equal(res.status, 200);
        const body = await res.json();
        assert.equal(body.status, 'ok');
        assert.equal(body.language, lang);
        assert.match(body.answer, new RegExp(`Mocked response in ${lang}`));
        assert.equal(body.trace.toolCalls.length, 1);
        assert.equal(body.trace.toolCalls[0].toolName, 'search_agricultural_knowledge');
        assert.equal(body.trace.toolCalls[0].status, 'success');
      } finally {
        await close();
      }
    });
  }

  it('enforces rate limiting with HTTP 429', async () => {
    const { baseUrl, close } = await startTestServer({
      agentRateLimitMax: 2,
      agentRunner: async ({ language }) => ({
        answer: 'ok',
        language,
        trace: { plan: { goal: 'test', steps: ['ok'], expectedTools: [] }, toolCalls: [], errors: [], finalResponse: 'ok' },
      }),
    });

    try {
      const payload = {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question: 'Check paddy status', language: 'en' }),
      };

      const r1 = await fetch(`${baseUrl}/api/agent/query`, payload);
      const r2 = await fetch(`${baseUrl}/api/agent/query`, payload);
      const r3 = await fetch(`${baseUrl}/api/agent/query`, payload);

      assert.equal(r1.status, 200);
      assert.equal(r2.status, 200);
      assert.equal(r3.status, 429);
      const body = await r3.json();
      assert.equal(body.status, 'error');
      assert.match(body.message, /Too many requests/i);
    } finally {
      await close();
    }
  });

  it('rate limits cleanly per client IP with X-Forwarded-For when trust proxy is configured', async () => {
    const loggedWarnings = [];
    const originalWarn = console.warn;
    const originalError = console.error;
    console.warn = (...args) => loggedWarnings.push(args.join(' '));
    console.error = (...args) => loggedWarnings.push(args.join(' '));

    const { baseUrl, close } = await startTestServer({
      trustProxy: 1,
      agentRateLimitMax: 2,
      agentRunner: async ({ language }) => ({
        answer: 'ok',
        language,
        trace: { plan: { goal: 'test', steps: ['ok'], expectedTools: [] }, toolCalls: [], errors: [], finalResponse: 'ok' },
      }),
    });

    try {
      const sendFromIp = (ip) =>
        fetch(`${baseUrl}/api/agent/query`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Forwarded-For': ip,
          },
          body: JSON.stringify({ question: 'Check paddy status', language: 'en' }),
        });

      const a1 = await sendFromIp('203.0.113.10');
      const a2 = await sendFromIp('203.0.113.10');
      const a3 = await sendFromIp('203.0.113.10');
      const b1 = await sendFromIp('203.0.113.11');

      assert.equal(a1.status, 200);
      assert.equal(a2.status, 200);
      assert.equal(a3.status, 429);
      assert.equal(b1.status, 200);
      assert.equal(
        loggedWarnings.some((msg) => msg.includes('ERR_ERL_UNEXPECTED_X_FORWARDED_FOR')),
        false,
      );
    } finally {
      console.warn = originalWarn;
      console.error = originalError;
      await close();
    }
  });

  it('rejects insecure TRUST_PROXY=true and accepts TRUST_PROXY=1 in env validation', () => {
    const rejectTrue = spawnSync(
      process.execPath,
      ['--input-type=module', '-e', 'import "./src/config/env.js"'],
      { env: { ...process.env, DOTENV_DISABLED: '1', TRUST_PROXY: 'true' }, encoding: 'utf8' },
    );
    assert.equal(rejectTrue.status, 1);
    assert.match(rejectTrue.stderr, /TRUST_PROXY=true is insecure/i);

    const acceptOne = spawnSync(
      process.execPath,
      ['--input-type=module', '-e', 'import { env } from "./src/config/env.js"; console.log(env.TRUST_PROXY);'],
      { env: { ...process.env, DOTENV_DISABLED: '1', TRUST_PROXY: '1' }, encoding: 'utf8' },
    );
    assert.equal(acceptOne.status, 0);
    assert.equal(acceptOne.stdout.trim(), '1');
  });

  it('sanitizes errors and never exposes keys, tokens, or stack traces', async () => {
    const loggedMessages = [];
    const originalConsoleError = console.error;
    console.error = (...args) => loggedMessages.push(args.join(' '));

    const { baseUrl, close } = await startTestServer({
      agentRunner: async () => {
        const leak = new Error('Failed calling key=AIzaFakeSecret999 Bearer topsecret123');
        leak.statusCode = 500;
        throw leak;
      },
    });

    try {
      const res = await fetch(`${baseUrl}/api/agent/query`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question: 'Check cotton advisory', language: 'en' }),
      });
      assert.equal(res.status, 500);
      const text = await res.text();
      assert.ok(!text.includes('AIzaFakeSecret999'));
      assert.ok(!text.includes('topsecret123'));
      assert.ok(!text.includes('at agentRunner'));
      const combinedLogs = loggedMessages.join('\n');
      assert.ok(!combinedLogs.includes('AIzaFakeSecret999'));
      assert.ok(!combinedLogs.includes('topsecret123'));
    } finally {
      console.error = originalConsoleError;
      await close();
    }
  });
});

describe('Server-side timeout, client disconnect cancellation & cleanup', () => {
  it('returns HTTP 504 on overall agent timeout and passes abortSignal to Gemini', async () => {
    let sawAbortSignal = false;
    let geminiAborted = false;

    const slowAiClient = {
      models: {
        generateContent({ config }) {
          sawAbortSignal = config?.abortSignal instanceof AbortSignal;
          return new Promise((_resolve, reject) => {
            if (config?.abortSignal?.aborted) {
              geminiAborted = true;
              reject(new DOMException('Aborted', 'AbortError'));
              return;
            }
            config?.abortSignal?.addEventListener(
              'abort',
              () => {
                geminiAborted = true;
                reject(new DOMException('Aborted', 'AbortError'));
              },
              { once: true },
            );
          });
        },
      },
    };

    const { baseUrl, close } = await startTestServer({
      agentTimeoutMs: 60,
      agentRunner: (input, opts) => runFarmingAgent(input, { ...opts, aiClient: slowAiClient }),
    });

    try {
      const res = await fetch(`${baseUrl}/api/agent/query`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question: 'Check paddy irrigation advice', language: 'en' }),
      });

      assert.equal(res.status, 504);
      const body = await res.json();
      assert.equal(body.status, 'error');
      assert.match(body.message, /timed out/i);
      assert.equal(sawAbortSignal, true);
      assert.equal(geminiAborted, true);
    } finally {
      await close();
    }
  });

  it('cancels during Open-Meteo tool fetch and starts no further Gemini iterations', async () => {
    let geminiCallCount = 0;
    let fetchAborted = false;

    globalThis.fetch = (_url, init) =>
      new Promise((_resolve, reject) => {
        if (init?.signal?.aborted) {
          fetchAborted = true;
          reject(new DOMException('Aborted', 'AbortError'));
          return;
        }
        init?.signal?.addEventListener(
          'abort',
          () => {
            fetchAborted = true;
            reject(new DOMException('Aborted', 'AbortError'));
          },
          { once: true },
        );
      });

    const mockAiClient = {
      models: {
        async generateContent() {
          geminiCallCount += 1;
          if (geminiCallCount === 1) {
            return {
              text: JSON.stringify({
                goal: 'Check weather',
                steps: ['Fetch Guntur weather'],
                expectedTools: ['get_weather_intelligence'],
              }),
            };
          }
          if (geminiCallCount === 2) {
            return {
              candidates: [
                {
                  content: {
                    role: 'model',
                    parts: [
                      {
                        functionCall: {
                          id: 'weather-1',
                          name: 'get_weather_intelligence',
                          args: { location: 'Guntur, Andhra Pradesh', days: 3 },
                        },
                      },
                    ],
                  },
                },
              ],
              functionCalls: [
                {
                  id: 'weather-1',
                  name: 'get_weather_intelligence',
                  args: { location: 'Guntur, Andhra Pradesh', days: 3 },
                },
              ],
            };
          }
          throw new Error('Should not execute another Gemini iteration after cancellation');
        },
      },
    };

    const controller = new AbortController();
    setTimeout(() => controller.abort(new DOMException('User cancelled', 'AbortError')), 50);

    await assert.rejects(
      () =>
        runFarmingAgent(
          { question: 'Check weather in Guntur', language: 'en', location: 'Guntur' },
          { aiClient: mockAiClient, signal: controller.signal },
        ),
      (err) => err?.name === 'AbortError',
    );

    assert.equal(fetchAborted, true);
    assert.equal(geminiCallCount, 2);
  });

  it('detects real client disconnect via HTTP and stops agent execution cleanly', async () => {
    let signalAborted = false;
    let agentDone;
    const agentFinished = new Promise((resolve) => {
      agentDone = resolve;
    });

    const { baseUrl, close } = await startTestServer({
      agentTimeoutMs: 5000,
      agentRunner: (_input, { signal }) =>
        new Promise((_resolve, reject) => {
          signal.addEventListener(
            'abort',
            () => {
              signalAborted = true;
              agentDone();
              reject(new DOMException('Client disconnected', 'AbortError'));
            },
            { once: true },
          );
        }),
    });

    try {
      const clientController = new AbortController();
      setTimeout(() => clientController.abort(), 40);

      await assert.rejects(
        () =>
          fetch(`${baseUrl}/api/agent/query`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ question: 'Check chilli advice', language: 'te' }),
            signal: clientController.signal,
          }),
        (err) => err?.name === 'AbortError',
      );

      await agentFinished;
      assert.equal(signalAborted, true);
    } finally {
      await close();
    }
  });

  it('does not attempt response after client disconnect and cleans up close listeners and timers', async () => {
    const createMockRes = () => {
      const res = new EventEmitter();
      res.writableEnded = false;
      res.destroyed = false;
      res.responseAttemptCount = 0;
      res.statusCode = null;
      res.body = null;
      res.status = (code) => {
        res.responseAttemptCount += 1;
        res.statusCode = code;
        return res;
      };
      res.json = (payload) => {
        res.body = payload;
        res.writableEnded = true;
        res.emit('close');
        return res;
      };
      return res;
    };

    const runRoute = (router, req, res) =>
      new Promise((resolve) => {
        let nextCalledWith = null;
        router.handle(req, res, (err) => {
          nextCalledWith = err ?? null;
          resolve(nextCalledWith);
        });
        const origJson = res.json;
        res.json = (payload) => {
          const out = origJson(payload);
          resolve(null);
          return out;
        };
        res.on('test-done', () => resolve(nextCalledWith));
      });

    // 1. Normal completion cleans up listener and does not fire abort
    let normalAborted = false;
    const normalRouter = createAgentRouter({
      agentTimeoutMs: 5000,
      authMiddleware: createMockAuthMiddleware(),
      agentRunner: async ({ language }, { signal }) => {
        signal.addEventListener('abort', () => {
          normalAborted = true;
        });
        return { answer: 'ok', language, trace: {} };
      },
    });
    const normalReq = {
      method: 'POST',
      url: '/query',
      body: { question: 'Paddy care?', language: 'en' },
    };
    const normalRes = createMockRes();
    await runRoute(normalRouter, normalReq, normalRes);
    assert.equal(normalRes.statusCode, 200);
    assert.equal(normalAborted, false);
    assert.equal(normalRes.listenerCount('close'), 0);

    // 2. Client disconnect before resolution skips sending any response and removes listener
    let disconnectSignalAborted = false;
    let finishAgent;
    const disconnectRouter = createAgentRouter({
      agentTimeoutMs: 5000,
      authMiddleware: createMockAuthMiddleware(),
      agentRunner: (_input, { signal }) =>
        new Promise((resolve) => {
          signal.addEventListener('abort', () => {
            disconnectSignalAborted = true;
            resolve({ answer: 'late', language: 'en', trace: {} });
          });
          finishAgent = resolve;
        }),
    });
    const disconnectReq = {
      method: 'POST',
      url: '/query',
      body: { question: 'Cotton care?', language: 'hi' },
    };
    const disconnectRes = createMockRes();
    let nextCalled = false;
    const routePromise = new Promise((resolve) => {
      disconnectRouter.handle(disconnectReq, disconnectRes, () => {
        nextCalled = true;
        resolve();
      });
      setTimeout(() => {
        disconnectRes.destroyed = true;
        disconnectRes.emit('close');
        setTimeout(resolve, 25);
      }, 20);
    });
    await routePromise;
    assert.equal(disconnectSignalAborted, true);
    assert.equal(disconnectRes.responseAttemptCount, 0);
    assert.equal(nextCalled, false);
    assert.equal(disconnectRes.listenerCount('close'), 0);
    if (finishAgent) finishAgent({ answer: 'done', language: 'hi', trace: {} });
  });

  it('validates AGENT_TIMEOUT_MS default (40000) and bounds in env.js', () => {
    const defaultCheck = spawnSync(
      process.execPath,
      ['--input-type=module', '-e', 'import { env } from "./src/config/env.js"; console.log(env.AGENT_TIMEOUT_MS);'],
      { env: { ...process.env, DOTENV_DISABLED: '1' }, encoding: 'utf8' },
    );
    assert.equal(defaultCheck.status, 0);
    assert.equal(defaultCheck.stdout.trim(), '40000');

    const tooLowCheck = spawnSync(
      process.execPath,
      ['--input-type=module', '-e', 'import "./src/config/env.js"'],
      { env: { ...process.env, DOTENV_DISABLED: '1', AGENT_TIMEOUT_MS: '100' }, encoding: 'utf8' },
    );
    assert.equal(tooLowCheck.status, 1);
  });
});

describe('Express authentication middleware & protected agent endpoint', () => {
  it('extracts exactly one Bearer token and rejects malformed headers', () => {
    assert.equal(extractBearerToken('Bearer valid-token-123'), 'valid-token-123');
    assert.equal(extractBearerToken('bearer   single-token  '), 'single-token');
    assert.equal(extractBearerToken(undefined), null);
    assert.equal(extractBearerToken('Basic abc123'), null);
    assert.equal(extractBearerToken('Bearer'), null);
    assert.equal(extractBearerToken('Bearer token1 token2'), null);
  });

  it('rejects missing, malformed, invalid, and expired tokens with HTTP 401 while keeping /api/health public', async () => {
    const verifyToken = async (token) => {
      if (token === 'valid-user-jwt') {
        return { id: 'verified-farmer-uuid', is_anonymous: true };
      }
      const err = new Error('Invalid or expired authentication token.');
      err.statusCode = 401;
      throw err;
    };

    const { baseUrl, close } = await startTestServer({
      verifyToken,
      agentRunner: async ({ language }) => ({
        answer: 'Authenticated response',
        language,
        trace: { plan: { goal: 'test', steps: ['ok'], expectedTools: [] }, toolCalls: [], errors: [], finalResponse: 'ok' },
      }),
    });

    try {
      // /api/health remains public
      const healthRes = await fetch(`${baseUrl}/api/health`);
      assert.equal(healthRes.status, 200);

      // Missing Authorization header -> 401
      const missingRes = await fetch(`${baseUrl}/api/agent/query`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question: 'Check paddy', language: 'en' }),
      });
      assert.equal(missingRes.status, 401);

      // Malformed Authorization header -> 401
      const malformedRes = await fetch(`${baseUrl}/api/agent/query`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer tok1 tok2',
        },
        body: JSON.stringify({ question: 'Check paddy', language: 'en' }),
      });
      assert.equal(malformedRes.status, 401);

      // Invalid token -> 401
      const invalidRes = await fetch(`${baseUrl}/api/agent/query`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer invalid-token',
        },
        body: JSON.stringify({ question: 'Check paddy', language: 'en' }),
      });
      assert.equal(invalidRes.status, 401);

      // Expired token -> 401
      const expiredRes = await fetch(`${baseUrl}/api/agent/query`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer expired-token',
        },
        body: JSON.stringify({ question: 'Check paddy', language: 'en' }),
      });
      assert.equal(expiredRes.status, 401);

      // Valid token -> 200
      const okRes = await fetch(`${baseUrl}/api/agent/query`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer valid-user-jwt',
        },
        body: JSON.stringify({ question: 'Check paddy', language: 'en' }),
      });
      assert.equal(okRes.status, 200);
      const okJson = await okRes.json();
      assert.equal(okJson.status, 'ok');
    } finally {
      await close();
    }
  });

  it('attaches verified req.user and req.accessToken without trusting body userId', async () => {
    const middleware = createAuthMiddleware({
      verifyToken: async () => ({ id: 'verified-supabase-user', is_anonymous: true }),
    });

    const req = {
      headers: { authorization: 'Bearer verified-jwt-999' },
      body: { userId: 'spoofed-body-user', question: 'Check chilli' },
      query: { userId: 'spoofed-query-user' },
    };

    let nextCalled = false;
    let statusSent = null;
    const res = {
      status(code) {
        statusSent = code;
        return this;
      },
      json() {
        return this;
      },
    };

    await middleware(req, res, () => {
      nextCalled = true;
    });

    assert.equal(nextCalled, true);
    assert.equal(statusSent, null);
    assert.equal(req.user.id, 'verified-supabase-user');
    assert.equal(req.accessToken, 'verified-jwt-999');
  });

  it('allows Authorization header in CORS preflight for configured origins', async () => {
    const { baseUrl, close } = await startTestServer();
    try {
      const preflight = await fetch(`${baseUrl}/api/agent/query`, {
        method: 'OPTIONS',
        headers: {
          Origin: 'http://localhost:5173',
          'Access-Control-Request-Method': 'POST',
          'Access-Control-Request-Headers': 'Content-Type, Authorization',
        },
      });
      assert.equal(preflight.status, 204);
      const allowHeaders = preflight.headers.get('access-control-allow-headers') || '';
      assert.match(allowHeaders, /Authorization/i);
    } finally {
      await close();
    }
  });
});

describe('Multimodal crop image validation & single-pass vision handling', () => {
  it('sends image inlineData exactly once in action planning and passes concise text observations into the tool-calling loop without resending image', async () => {
    const sampleBase64 = Buffer.from('synthetic-crop-jpeg-payload-for-unit-test').toString('base64');
    const capturedCalls = [];

    const mockAiClient = {
      models: {
        async generateContent({ contents, config }) {
          capturedCalls.push({ contents, config });
          if (capturedCalls.length === 1) {
            return {
              text: JSON.stringify({
                goal: 'Inspect leaf symptoms and search extension guidance',
                steps: ['Observe visible crop leaf symptoms', 'Search chilli IPM knowledge'],
                expectedTools: ['search_agricultural_knowledge'],
                imageObservations: {
                  visiblePlantFeatures: 'Green chilli leaves and stem tips in bright daylight.',
                  visibleDamageOrDiscoloration: 'Upward leaf margin curling and slight mottling.',
                  possiblePatterns: 'Consistent with possible sucking pest pressure (e.g. thrips/mites); not definitive.',
                  imageQualityLimitations: 'Leaf undersides are not clearly visible.',
                  additionalObservationsNeeded: 'Check leaf undersides and recent humidity.',
                },
              }),
            };
          }
          if (capturedCalls.length === 2) {
            return {
              candidates: [
                {
                  content: {
                    role: 'model',
                    parts: [
                      {
                        functionCall: {
                          id: 'img-tool-1',
                          name: 'search_agricultural_knowledge',
                          args: { query: 'chilli leaf curl thrips', crop: 'chilli' },
                        },
                      },
                    ],
                  },
                },
              ],
              functionCalls: [
                {
                  id: 'img-tool-1',
                  name: 'search_agricultural_knowledge',
                  args: { query: 'chilli leaf curl thrips', crop: 'chilli' },
                },
              ],
            };
          }
          return {
            candidates: [
              {
                content: {
                  role: 'model',
                  parts: [{ text: 'Visible upward curling may indicate thrips; consult KVK.' }],
                },
              },
            ],
            functionCalls: [],
            text: 'Visible upward curling may indicate thrips; consult KVK.',
          };
        },
      },
    };

    const { baseUrl, close } = await startTestServer({
      agentRunner: (input) => runFarmingAgent(input, { aiClient: mockAiClient }),
    });

    try {
      const res = await fetch(`${baseUrl}/api/agent/query`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          question: 'What visible symptoms are on this chilli leaf?',
          language: 'en',
          location: 'Guntur, Andhra Pradesh',
          image: {
            mimeType: 'image/jpeg',
            data: sampleBase64,
          },
        }),
      });

      assert.equal(res.status, 200);
      const body = await res.json();
      assert.equal(body.status, 'ok');
      assert.match(body.answer, /thrips/i);

      // Call 1 (action planning) is the ONLY call containing image inlineData
      assert.equal(capturedCalls.length, 3);
      const callsWithInlineData = capturedCalls.filter((call) =>
        JSON.stringify(call.contents).includes('"inlineData"'),
      );
      assert.equal(callsWithInlineData.length, 1);
      assert.equal(callsWithInlineData[0], capturedCalls[0]);

      const planParts = capturedCalls[0].contents[0].parts;
      assert.equal(planParts[1]?.inlineData?.mimeType, 'image/jpeg');
      assert.equal(planParts[1]?.inlineData?.data, sampleBase64);

      // Main tool-calling loop calls contain text observations and zero inlineData/base64
      const loopInitialParts = capturedCalls[1].contents[0].parts;
      assert.equal(loopInitialParts.length, 1);
      assert.match(loopInitialParts[0].text, /Upward leaf margin curling/);
      assert.match(loopInitialParts[0].text, /Leaf undersides are not clearly visible/);
      assert.equal(JSON.stringify(capturedCalls[1].contents).includes(sampleBase64), false);
      assert.equal(JSON.stringify(capturedCalls[2].contents).includes(sampleBase64), false);

      // All three tools remain declared in AUTO mode
      const declaredToolNames = capturedCalls[1].config.tools[0].functionDeclarations.map(
        (d) => d.name,
      );
      assert.deepEqual(declaredToolNames, [
        'get_weather_intelligence',
        'search_agricultural_knowledge',
        'search_farmer_case_history',
      ]);

      const sysInstruction = capturedCalls[1].config.systemInstruction;
      assert.match(sysInstruction, /definitive single-disease diagnosis/i);
      assert.match(sysInstruction, /image quality limitations/i);

      // Privacy: uploaded base64 image must never be returned in trace or response body
      const rawJson = JSON.stringify(body);
      assert.equal(rawJson.includes(sampleBase64), false);
      assert.equal(body.trace.toolCalls.length, 1);
      assert.equal(body.trace.toolCalls[0].toolName, 'search_agricultural_knowledge');
    } finally {
      await close();
    }
  });

  it('never resends inlineData in synthesizeResponse and cleans up aborted vision analysis', async () => {
    const sampleBase64 = Buffer.from('synthetic-synthesis-vision-bytes').toString('base64');
    const calls = [];

    const maxIterClient = {
      models: {
        async generateContent({ contents }) {
          calls.push(contents);
          if (calls.length === 1) {
            return {
              text: JSON.stringify({
                goal: 'Analyze photo across tool checks',
                steps: ['Search crop knowledge'],
                expectedTools: ['search_agricultural_knowledge'],
                imageObservations: {
                  visiblePlantFeatures: 'Paddy leaves',
                  visibleDamageOrDiscoloration: 'Brown leaf lesions',
                  possiblePatterns: 'Possible sheath/leaf spot stress',
                  imageQualityLimitations: 'Slight glare on wet leaf',
                  additionalObservationsNeeded: 'Check basal stem near water line',
                },
              }),
            };
          }
          // Force 5 tool-calling iterations to reach synthesizeResponse (call #7)
          if (calls.length <= 6) {
            return {
              candidates: [
                {
                  content: {
                    role: 'model',
                    parts: [
                      {
                        functionCall: {
                          id: `loop-${calls.length}`,
                          name: 'search_agricultural_knowledge',
                          args: { query: 'paddy sheath blight', crop: 'paddy' },
                        },
                      },
                    ],
                  },
                },
              ],
              functionCalls: [
                {
                  id: `loop-${calls.length}`,
                  name: 'search_agricultural_knowledge',
                  args: { query: 'paddy sheath blight', crop: 'paddy' },
                },
              ],
            };
          }
          return {
            text: 'Synthesized safe guidance based on visual observations and KVK referral.',
          };
        },
      },
    };

    const result = await runFarmingAgent(
      {
        question: 'What is happening to these paddy leaves?',
        language: 'en',
        image: { mimeType: 'image/png', data: sampleBase64 },
      },
      { aiClient: maxIterClient },
    );

    assert.equal(result.trace.stoppedReason, 'max_iterations_reached');
    // 1 vision plan call + 5 loop calls + 1 synthesis call = 7 total calls
    assert.equal(calls.length, 7);
    const inlineDataCalls = calls.filter((c) => JSON.stringify(c).includes('"inlineData"'));
    assert.equal(inlineDataCalls.length, 1);
    assert.equal(inlineDataCalls[0], calls[0]);
    for (let i = 1; i < calls.length; i += 1) {
      assert.equal(JSON.stringify(calls[i]).includes(sampleBase64), false);
    }

    // Verify abort during vision action-planning cleans up and rejects with AbortError
    const controller = new AbortController();
    let abortedInPlan = false;
    const abortingClient = {
      models: {
        generateContent({ config }) {
          return new Promise((_resolve, reject) => {
            config.abortSignal.addEventListener(
              'abort',
              () => {
                abortedInPlan = true;
                reject(new DOMException('Aborted', 'AbortError'));
              },
              { once: true },
            );
          });
        },
      },
    };

    setTimeout(() => controller.abort(new DOMException('Cancelled', 'AbortError')), 25);
    await assert.rejects(
      () =>
        runFarmingAgent(
          {
            question: 'Inspect this leaf',
            language: 'en',
            image: { mimeType: 'image/jpeg', data: sampleBase64 },
          },
          { aiClient: abortingClient, signal: controller.signal },
        ),
      (err) => err?.name === 'AbortError',
    );
    assert.equal(abortedInPlan, true);
  });

  it('rejects unsupported MIME type, invalid base64, and oversized images with HTTP 400', async () => {
    const { baseUrl, close } = await startTestServer();
    try {
      const badMime = await fetch(`${baseUrl}/api/agent/query`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          question: 'Check leaf',
          language: 'en',
          image: { mimeType: 'image/gif', data: 'R0lGODlhAQABAAAAACw=' },
        }),
      });
      assert.equal(badMime.status, 400);

      const badBase64 = await fetch(`${baseUrl}/api/agent/query`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          question: 'Check leaf',
          language: 'en',
          image: { mimeType: 'image/jpeg', data: 'not-valid!base64$$$===' },
        }),
      });
      assert.equal(badBase64.status, 400);

      const oversized = await fetch(`${baseUrl}/api/agent/query`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          question: 'Check leaf',
          language: 'en',
          image: { mimeType: 'image/jpeg', data: 'AAAA'.repeat(115_000) },
        }),
      });
      assert.equal(oversized.status, 400);
    } finally {
      await close();
    }
  });

  it('validates IMAGE_AGENT_TIMEOUT_MS default (60000) and bounds while keeping AGENT_TIMEOUT_MS (40000)', () => {
    const defaultsRun = spawnSync(
      process.execPath,
      [
        '--input-type=module',
        '-e',
        'import { env } from "./src/config/env.js"; console.log(JSON.stringify({ text: env.AGENT_TIMEOUT_MS, image: env.IMAGE_AGENT_TIMEOUT_MS }));',
      ],
      { env: { ...process.env, DOTENV_DISABLED: '1' }, encoding: 'utf8' },
    );
    assert.equal(defaultsRun.status, 0);
    assert.deepEqual(JSON.parse(defaultsRun.stdout.trim()), { text: 40_000, image: 60_000 });

    const tooHighRun = spawnSync(
      process.execPath,
      ['--input-type=module', '-e', 'import "./src/config/env.js";'],
      { env: { ...process.env, DOTENV_DISABLED: '1', IMAGE_AGENT_TIMEOUT_MS: '125000' }, encoding: 'utf8' },
    );
    assert.notEqual(tooHighRun.status, 0);
  });

  it('uses separate text and image timeouts and emits sanitized structured timeout warnings', async () => {
    const warnings = [];
    const originalWarn = console.warn;
    console.warn = (...args) => warnings.push(args.join(' '));

    const sampleBase64 = Buffer.from('synthetic-timeout-image').toString('base64');

    const { baseUrl, close } = await startTestServer({
      agentTimeoutMs: 40,
      imageAgentTimeoutMs: 220,
      agentRunner: async ({ image }, { signal, onOperation }) => {
        onOperation?.('generateContent');
        await new Promise((resolve, reject) => {
          const timer = setTimeout(resolve, 90);
          signal.addEventListener(
            'abort',
            () => {
              clearTimeout(timer);
              reject(new DOMException('Aborted', 'AbortError'));
            },
            { once: true },
          );
        });
        return {
          answer: image ? 'Image processed cleanly' : 'Text processed cleanly',
          language: 'en',
          trace: { toolCalls: [] },
        };
      },
    });

    try {
      // Text request hits short 40ms text timeout while logging sanitized warning
      const textRes = await fetch(`${baseUrl}/api/agent/query`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question: 'Secret farmer question text', language: 'en' }),
      });
      assert.equal(textRes.status, 504);

      // Image request succeeds within 220ms image timeout
      const imgRes = await fetch(`${baseUrl}/api/agent/query`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          question: 'Analyze crop leaf photo',
          language: 'en',
          image: { mimeType: 'image/jpeg', data: sampleBase64 },
        }),
      });
      assert.equal(imgRes.status, 200);
      const imgBody = await imgRes.json();
      assert.equal(imgBody.answer, 'Image processed cleanly');

      assert.equal(warnings.length, 1);
      assert.match(warnings[0], /\[FarmSaathi Agent Timeout\]/);
      assert.match(warnings[0], /"operation":"generateContent"/);
      assert.match(warnings[0], /"hasImage":false/);
      assert.match(warnings[0], /"timeoutMs":40/);
      assert.match(warnings[0], /"cancelReason":"timeout"/);
      assert.equal(warnings[0].includes('Secret farmer question text'), false);
      assert.equal(warnings[0].includes(sampleBase64), false);
    } finally {
      console.warn = originalWarn;
      await close();
    }
  });
});

describe('Gemini temporary 503/429 retry policy, backoff, abort & permanent errors', () => {
  it('recovers from temporary 503 UNAVAILABLE errors in single-pass vision planning without resending image in tool loop', async () => {
    const sampleBase64 = Buffer.from('synthetic-503-recovery-image').toString('base64');
    const calls = [];
    let planAttempt = 0;

    const recoveringAiClient = {
      models: {
        async generateContent({ contents }) {
          calls.push(contents);
          if (planAttempt < 2) {
            planAttempt += 1;
            const err = new Error(
              JSON.stringify({
                error: {
                  code: 503,
                  message: 'This model is currently experiencing high demand.',
                  status: 'UNAVAILABLE',
                },
              }),
            );
            err.status = 503;
            throw err;
          }

          if (calls.length === 3) {
            return {
              text: JSON.stringify({
                goal: 'Inspect photo and search guidance',
                steps: ['Check visible symptoms'],
                expectedTools: [],
                imageObservations: {
                  visiblePlantFeatures: 'Cotton leaves',
                  visibleDamageOrDiscoloration: 'Slight yellowing along margins',
                  possiblePatterns: 'Possible nutrient or sucking pest stress',
                  imageQualityLimitations: 'Moderate shadow on lower leaves',
                  additionalObservationsNeeded: 'Check underside for whiteflies/aphids',
                },
              }),
            };
          }

          return {
            text: 'Visible yellowing on cotton leaves may relate to sucking pests or nutrient stress; consult local KVK.',
            functionCalls: [],
          };
        },
      },
    };

    const result = await runFarmingAgent(
      {
        question: 'My cotton leaves are turning yellow',
        language: 'en',
        image: { mimeType: 'image/jpeg', data: sampleBase64 },
      },
      {
        aiClient: recoveringAiClient,
        retryOptions: { baseDelayMs: 5, maxDelayMs: 20, random: () => 0.5 },
      },
    );

    assert.match(result.answer, /cotton leaves/i);
    // 3 vision planning attempts (2 transient 503s + 1 recovery) + 1 text-only main call
    assert.equal(calls.length, 4);
    assert.equal(calls[0][0].parts[1]?.inlineData?.data, sampleBase64);
    assert.equal(calls[2][0].parts[1]?.inlineData?.data, sampleBase64);
    assert.equal(JSON.stringify(calls[3]).includes('"inlineData"'), false);
    assert.equal(JSON.stringify(calls[3]).includes(sampleBase64), false);
    assert.match(calls[3][0].parts[0].text, /Slight yellowing along margins/);
  });

  it('stops after max 2 retries (3 total attempts) on repeated 503 UNAVAILABLE and returns sanitized 503', async () => {
    const loggedErrors = [];
    const origError = console.error;
    console.error = (...args) => loggedErrors.push(args.join(' '));

    let attempts = 0;
    const always503Client = {
      models: {
        async generateContent() {
          attempts += 1;
          const err = new Error(
            JSON.stringify({
              error: {
                code: 503,
                message: 'This model is currently experiencing high demand. key=AIzaHiddenTestKey999',
                status: 'UNAVAILABLE',
              },
            }),
          );
          err.status = 503;
          throw err;
        },
      },
    };

    try {
      await assert.rejects(
        () =>
          runFarmingAgent(
            { question: 'Check paddy water management', language: 'en' },
            {
              aiClient: always503Client,
              retryOptions: { baseDelayMs: 5, maxDelayMs: 15, random: () => 0.5 },
            },
          ),
        (err) => err?.statusCode === 503 && /high demand/i.test(err.message),
      );
      assert.equal(attempts, 3);
      const combinedLogs = loggedErrors.join('\n');
      assert.match(combinedLogs, /"httpStatus":503/);
      assert.match(combinedLogs, /"providerCode":"UNAVAILABLE"/);
      assert.equal(combinedLogs.includes('AIzaHiddenTestKey999'), false);
    } finally {
      console.error = origError;
    }
  });

  it('retries transient 429, 500, and network errors while never retrying permanent errors', async () => {
    const transient429 = Object.assign(new Error('Rate limit temporarily reached'), { status: 429 });
    const transient500 = Object.assign(new Error('Internal error'), { status: 500 });
    const transientNet = Object.assign(new Error('fetch failed'), {
      cause: { code: 'ECONNRESET' },
    });
    assert.equal(isRetryableGeminiError(transient429), true);
    assert.equal(isRetryableGeminiError(transient500), true);
    assert.equal(isRetryableGeminiError(transientNet), true);

    const permInvalidArg = Object.assign(
      new Error(JSON.stringify({ error: { code: 400, status: 'INVALID_ARGUMENT', message: 'Bad schema' } })),
      { status: 400 },
    );
    const permApiKey = Object.assign(new Error('API_KEY_INVALID'), { status: 401 });
    const permPermission = Object.assign(new Error('PERMISSION_DENIED'), { status: 403 });
    const permNotFound = Object.assign(new Error('NOT_FOUND'), { status: 404 });
    const permBilling429 = Object.assign(
      new Error('Quota exceeded for metric free_tier limit: 0'),
      { status: 429 },
    );

    for (const permErr of [permInvalidArg, permApiKey, permPermission, permNotFound, permBilling429]) {
      assert.equal(isRetryableGeminiError(permErr), false);
      let calls = 0;
      await assert.rejects(
        () =>
          callGeminiWithRetry(
            async () => {
              calls += 1;
              throw permErr;
            },
            undefined,
            { baseDelayMs: 5, maxDelayMs: 15 },
          ),
        (err) => err === permErr,
      );
      assert.equal(calls, 1);
    }

    // Verify retryable 429 recovers cleanly
    let rateCalls = 0;
    const recovered = await callGeminiWithRetry(
      async () => {
        rateCalls += 1;
        if (rateCalls === 1) {
          throw transient429;
        }
        return 'ok-after-429';
      },
      undefined,
      { baseDelayMs: 5, maxDelayMs: 15 },
    );
    assert.equal(recovered, 'ok-after-429');
    assert.equal(rateCalls, 2);
  });

  it('aborts promptly during backoff sleep and skips retries when remaining deadline budget is insufficient', async () => {
    const controller = new AbortController();
    let calls = 0;

    setTimeout(() => controller.abort(new DOMException('Cancelled during backoff', 'AbortError')), 15);

    const startedAt = Date.now();
    await assert.rejects(
      () =>
        callGeminiWithRetry(
          async () => {
            calls += 1;
            const err = new Error('UNAVAILABLE');
            err.status = 503;
            throw err;
          },
          controller.signal,
          { baseDelayMs: 2000, maxDelayMs: 2500, random: () => 0.5 },
        ),
      (err) => err?.name === 'AbortError',
    );
    const elapsed = Date.now() - startedAt;
    assert.equal(calls, 1);
    assert.ok(elapsed < 500, `Expected immediate abort during backoff, took ${elapsed}ms`);

    // Deadline constraint check: remainingMs <= delayMs + 250 prevents another retry
    let budgetCalls = 0;
    await assert.rejects(
      () =>
        callGeminiWithRetry(
          async () => {
            budgetCalls += 1;
            const err = new Error('High demand');
            err.status = 503;
            throw err;
          },
          undefined,
          {
            baseDelayMs: 600,
            maxDelayMs: 2000,
            deadlineAt: Date.now() + 300,
          },
        ),
      (err) => err?.status === 503,
    );
    assert.equal(budgetCalls, 1);
  });

  it('includes natural conversational language instructions for English, Hindi, and Telugu', async () => {
    const capturedInstructions = {};

    for (const lang of ['en', 'hi', 'te']) {
      let callCount = 0;
      const client = {
        models: {
          async generateContent({ config }) {
            callCount += 1;
            if (callCount === 1) {
              return {
                text: JSON.stringify({
                  goal: 'Answer cleanly',
                  steps: ['Provide safe guidance'],
                  expectedTools: [],
                }),
              };
            }
            capturedInstructions[lang] = config.systemInstruction;
            return { text: `Response in ${lang}`, functionCalls: [] };
          },
        },
      };

      await runFarmingAgent({ question: 'Check paddy', language: lang }, { aiClient: client });
    }

    assert.match(capturedInstructions.en, /Indian English/i);
    assert.match(capturedInstructions.en, /en-IN/);
    assert.match(capturedInstructions.hi, /everyday Indian Hindi/i);
    assert.match(capturedInstructions.hi, /simple, familiar Hindi/i);
    assert.match(capturedInstructions.te, /Andhra Pradesh/i);
    assert.match(capturedInstructions.te, /excessive Sanskritised/i);
  });
});
