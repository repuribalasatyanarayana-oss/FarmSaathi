import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createApp } from '../src/app.js';
import { DEFAULT_CASE_RATE_LIMITS } from '../src/routes/caseRoutes.js';
import { runFarmingAgent } from '../src/services/geminiAgent.js';
import {
  deleteFarmerCase,
  getFarmerCases,
  saveFarmerCase,
} from '../src/services/caseHistoryService.js';
import { executeRegisteredTool } from '../src/tools/registry.js';

function createMockSupabaseUserClient(handlers = {}) {
  const operations = [];

  const client = {
    operations,
    from(table) {
      assert.equal(table, 'farmer_cases');
      return {
        insert(row) {
          operations.push({ op: 'insert', row });
          return {
            select(cols) {
              return {
                single() {
                  return {
                    abortSignal() {
                      return this;
                    },
                    then(resolve, reject) {
                      Promise.resolve(handlers.onInsert ? handlers.onInsert(row, cols) : { data: null, error: null }).then(
                        resolve,
                        reject,
                      );
                    },
                  };
                },
              };
            },
          };
        },
        select(cols) {
          const filters = [];
          let orderSpec = null;
          let limitVal = null;
          const builder = {
            eq(col, val) {
              filters.push([col, val]);
              return builder;
            },
            order(col, opts) {
              orderSpec = { col, opts };
              return builder;
            },
            limit(n) {
              limitVal = n;
              return builder;
            },
            abortSignal() {
              return builder;
            },
            then(resolve, reject) {
              operations.push({ op: 'select', cols, filters, orderSpec, limitVal });
              Promise.resolve(
                handlers.onSelect
                  ? handlers.onSelect({ cols, filters, orderSpec, limitVal })
                  : { data: [], error: null },
              ).then(resolve, reject);
            },
          };
          return builder;
        },
        delete() {
          const filters = [];
          const builder = {
            eq(col, val) {
              filters.push([col, val]);
              return builder;
            },
            select(cols) {
              return {
                abortSignal() {
                  return this;
                },
                then(resolve, reject) {
                  operations.push({ op: 'delete', cols, filters });
                  Promise.resolve(
                    handlers.onDelete ? handlers.onDelete({ cols, filters }) : { data: [], error: null },
                  ).then(resolve, reject);
                },
              };
            },
          };
          return builder;
        },
      };
    },
  };

  return client;
}

async function startCaseTestServer({ userId = 'farmer-uuid-A', userClient, verifyToken } = {}) {
  const factoryCalls = [];
  const app = createApp({
    verifyToken:
      verifyToken ??
      (async (token) => {
        if (token === 'valid-farmer-jwt') {
          return { id: userId, is_anonymous: true };
        }
        const err = new Error('Invalid token');
        err.statusCode = 401;
        throw err;
      }),
    userClientFactory: (token) => {
      factoryCalls.push(token);
      return userClient ?? createMockSupabaseUserClient();
    },
  });

  const server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  const { port } = server.address();
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    factoryCalls,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

describe('Farmer case-history service & routes (Stage 3B)', () => {
  it('requires explicit affirmative consent (consent: true) for POST /api/cases', async () => {
    const mockClient = createMockSupabaseUserClient();
    const { baseUrl, close } = await startCaseTestServer({ userClient: mockClient });

    try {
      const noConsentRes = await fetch(`${baseUrl}/api/cases`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer valid-farmer-jwt',
        },
        body: JSON.stringify({
          crop: 'paddy',
          location: 'Warangal',
          question: 'How to manage AWD in paddy?',
          answer: 'Use shallow flooding and AWD cycles.',
          language: 'en',
          consent: false,
        }),
      });
      assert.equal(noConsentRes.status, 400);
      assert.equal(mockClient.operations.length, 0);

      await assert.rejects(
        () =>
          saveFarmerCase({
            userClient: mockClient,
            userId: 'farmer-uuid-A',
            caseInput: {
              crop: 'paddy',
              location: 'Warangal',
              question: 'Paddy question?',
              answer: 'Paddy answer.',
              language: 'en',
              consent: false,
            },
          }),
        (err) => err?.statusCode === 400,
      );
    } finally {
      await close();
    }
  });

  it('rejects client-supplied user_id, consent_at, created_at, or unexpected fields', async () => {
    const mockClient = createMockSupabaseUserClient();
    const { baseUrl, close } = await startCaseTestServer({ userClient: mockClient });

    try {
      for (const extraField of [
        { user_id: '00000000-0000-4000-8000-000000000099' },
        { consent_at: '2026-01-01T00:00:00.000Z' },
        { created_at: '2026-01-01T00:00:00.000Z' },
        { unexpected: 'value' },
      ]) {
        const res = await fetch(`${baseUrl}/api/cases`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer valid-farmer-jwt',
          },
          body: JSON.stringify({
            crop: 'chilli',
            location: 'Guntur',
            question: 'Chilli leaf curl?',
            answer: 'Monitor thrips and mites.',
            language: 'en',
            consent: true,
            ...extraField,
          }),
        });
        assert.equal(res.status, 400);
      }
      assert.equal(mockClient.operations.length, 0);
    } finally {
      await close();
    }
  });

  it('derives user_id from req.user.id, generates server consent_at, and uses user-scoped client', async () => {
    const mockClient = createMockSupabaseUserClient({
      onInsert: (row) => ({
        data: {
          id: '11111111-1111-4111-8111-111111111111',
          crop: row.crop,
          location: row.location,
          question: row.question,
          answer: row.answer,
          language: row.language,
          consent_at: row.consent_at,
          created_at: '2026-12-08T10:00:00.000Z',
        },
        error: null,
      }),
    });
    const { baseUrl, factoryCalls, close } = await startCaseTestServer({
      userId: 'verified-farmer-uuid-A',
      userClient: mockClient,
    });

    try {
      const before = Date.now();
      const res = await fetch(`${baseUrl}/api/cases`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer valid-farmer-jwt',
        },
        body: JSON.stringify({
          crop: 'chilli',
          location: 'Guntur, Andhra Pradesh',
          question: 'My chilli leaves are curling.',
          answer: 'Inspect for thrips or mites and consult KVK.',
          language: 'en',
          consent: true,
        }),
      });
      const after = Date.now();

      assert.equal(res.status, 201);
      const body = await res.json();
      assert.equal(body.status, 'ok');
      assert.equal(body.case.crop, 'chilli');
      assert.deepEqual(factoryCalls, ['valid-farmer-jwt']);
      assert.equal(mockClient.operations.length, 1);
      const insertedRow = mockClient.operations[0].row;
      assert.equal(insertedRow.user_id, 'verified-farmer-uuid-A');
      const consentMs = Date.parse(insertedRow.consent_at);
      assert.ok(consentMs >= before && consentMs <= after);
    } finally {
      await close();
    }
  });

  it('orders cases newest first and enforces max limit 20 in service and routes', async () => {
    const mockClient = createMockSupabaseUserClient({
      onSelect: ({ limitVal }) => ({
        data: [
          {
            id: '22222222-2222-4222-8222-222222222222',
            crop: 'cotton',
            location: 'Adilabad',
            question: 'Latest cotton question',
            answer: 'Latest cotton answer',
            language: 'hi',
            consent_at: '2026-12-08T10:00:00.000Z',
            created_at: '2026-12-08T10:00:00.000Z',
          },
        ],
        error: null,
        limitVal,
      }),
    });

    const cases = await getFarmerCases({
      userClient: mockClient,
      userId: 'verified-farmer-uuid-A',
      limit: 50,
    });
    assert.equal(cases.length, 1);
    const selectOp = mockClient.operations[0];
    assert.equal(selectOp.limitVal, 20);
    assert.deepEqual(selectOp.orderSpec, { col: 'created_at', opts: { ascending: false } });
    assert.deepEqual(selectOp.filters, [['user_id', 'verified-farmer-uuid-A']]);

    const { baseUrl, close } = await startCaseTestServer({ userClient: mockClient });
    try {
      const badLimitRes = await fetch(`${baseUrl}/api/cases?limit=25`, {
        headers: { Authorization: 'Bearer valid-farmer-jwt' },
      });
      assert.equal(badLimitRes.status, 400);

      const okRes = await fetch(`${baseUrl}/api/cases?limit=5`, {
        headers: { Authorization: 'Bearer valid-farmer-jwt' },
      });
      assert.equal(okRes.status, 200);
      const okJson = await okRes.json();
      assert.equal(okJson.cases.length, 1);
    } finally {
      await close();
    }
  });

  it('rejects invalid UUID and restricts deletion to owned cases', async () => {
    const mockClient = createMockSupabaseUserClient({
      onDelete: ({ filters }) => {
        const idFilter = filters.find(([col]) => col === 'id')?.[1];
        if (idFilter === '33333333-3333-4333-8333-333333333333') {
          return { data: [{ id: idFilter }], error: null };
        }
        return { data: [], error: null };
      },
    });

    const { baseUrl, close } = await startCaseTestServer({
      userId: 'farmer-owner-uuid',
      userClient: mockClient,
    });

    try {
      const badUuidRes = await fetch(`${baseUrl}/api/cases/not-a-uuid`, {
        method: 'DELETE',
        headers: { Authorization: 'Bearer valid-farmer-jwt' },
      });
      assert.equal(badUuidRes.status, 400);

      const notOwnedRes = await fetch(
        `${baseUrl}/api/cases/44444444-4444-4444-8444-444444444444`,
        {
          method: 'DELETE',
          headers: { Authorization: 'Bearer valid-farmer-jwt' },
        },
      );
      assert.equal(notOwnedRes.status, 404);

      const ownedRes = await fetch(
        `${baseUrl}/api/cases/33333333-3333-4333-8333-333333333333`,
        {
          method: 'DELETE',
          headers: { Authorization: 'Bearer valid-farmer-jwt' },
        },
      );
      assert.equal(ownedRes.status, 200);

      const deleteOp = mockClient.operations.at(-1);
      assert.deepEqual(deleteOp.filters, [
        ['id', '33333333-3333-4333-8333-333333333333'],
        ['user_id', 'farmer-owner-uuid'],
      ]);

      const directDelete = await deleteFarmerCase({
        userClient: mockClient,
        userId: 'farmer-owner-uuid',
        caseId: '44444444-4444-4444-8444-444444444444',
      });
      assert.equal(directDelete.deleted, false);
    } finally {
      await close();
    }
  });

  it('requires authentication on all /api/cases endpoints', async () => {
    const { baseUrl, close } = await startCaseTestServer();
    try {
      const getRes = await fetch(`${baseUrl}/api/cases`);
      const postRes = await fetch(`${baseUrl}/api/cases`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const delRes = await fetch(`${baseUrl}/api/cases/33333333-3333-4333-8333-333333333333`, {
        method: 'DELETE',
      });
      assert.equal(getRes.status, 401);
      assert.equal(postRes.status, 401);
      assert.equal(delRes.status, 401);
    } finally {
      await close();
    }
  });
});

describe('Third agent tool: search_farmer_case_history', () => {
  it('validates bounded limit (<= 5) and strictly rejects user_id or extra filters', async () => {
    const tooHigh = await executeRegisteredTool('search_farmer_case_history', { limit: 10 });
    assert.equal(tooHigh.ok, false);
    assert.ok(tooHigh.details?.limit);

    const rejectedUserId = await executeRegisteredTool('search_farmer_case_history', {
      limit: 3,
      user_id: 'other-farmer-uuid',
    });
    assert.equal(rejectedUserId.ok, false);
    assert.equal(rejectedUserId.error, 'Invalid tool arguments.');

    const rejectedEmail = await executeRegisteredTool('search_farmer_case_history', {
      limit: 2,
      email: 'farmer@example.com',
    });
    assert.equal(rejectedEmail.ok, false);
  });

  it('retrieves only the authenticated farmer cases via user-scoped client and records trace', async () => {
    const mockClient = createMockSupabaseUserClient({
      onSelect: ({ filters }) => {
        const userFilter = filters.find(([col]) => col === 'user_id')?.[1];
        assert.equal(userFilter, 'auth-farmer-uuid-77');
        return {
          data: [
            {
              id: '55555555-5555-4555-8555-555555555555',
              crop: 'maize',
              location: 'Karimnagar',
              question: 'Previous maize fall armyworm question',
              answer: 'Previous maize IPM guidance from ICAR-IIMR.',
              language: 'en',
              consent_at: '2026-12-07T08:00:00.000Z',
              created_at: '2026-12-07T08:00:00.000Z',
            },
          ],
          error: null,
        };
      },
    });

    let callCount = 0;
    const mockAiClient = {
      models: {
        async generateContent({ config }) {
          callCount += 1;
          if (callCount === 1) {
            return {
              text: JSON.stringify({
                goal: 'Recall farmer history',
                steps: ['Retrieve farmer past cases'],
                expectedTools: ['search_farmer_case_history'],
              }),
            };
          }
          if (callCount === 2) {
            assert.ok(
              config.tools[0].functionDeclarations.some(
                (d) => d.name === 'search_farmer_case_history',
              ),
            );
            return {
              candidates: [
                {
                  content: {
                    role: 'model',
                    parts: [
                      {
                        functionCall: {
                          id: 'hist-1',
                          name: 'search_farmer_case_history',
                          args: { limit: 3, crop: 'maize' },
                        },
                      },
                    ],
                  },
                },
              ],
              functionCalls: [
                {
                  id: 'hist-1',
                  name: 'search_farmer_case_history',
                  args: { limit: 3, crop: 'maize' },
                },
              ],
            };
          }
          return {
            candidates: [
              {
                content: {
                  role: 'model',
                  parts: [{ text: 'In your previous Karimnagar maize case, we discussed FAW scouting.' }],
                },
              },
            ],
            functionCalls: [],
            text: 'In your previous Karimnagar maize case, we discussed FAW scouting.',
          };
        },
      },
    };

    const result = await runFarmingAgent(
      {
        question: 'Recall my previous maize case in Karimnagar',
        language: 'en',
      },
      {
        aiClient: mockAiClient,
        userContext: { userId: 'auth-farmer-uuid-77', userClient: mockClient },
      },
    );

    assert.equal(result.trace.toolCalls.length, 1);
    assert.equal(result.trace.toolCalls[0].toolName, 'search_farmer_case_history');
    assert.equal(result.trace.toolCalls[0].status, 'success');
    assert.equal(result.trace.toolCalls[0].observation.found, true);
    assert.equal(
      result.trace.toolCalls[0].observation.cases[0].id,
      '55555555-5555-4555-8555-555555555555',
    );
    assert.equal(mockClient.operations.length, 1);
  });

  it('does not invoke history tool automatically for ordinary questions and instructs Gemini accordingly', async () => {
    const mockClient = createMockSupabaseUserClient();
    let capturedSystemInstruction = '';
    let callCount = 0;

    const mockAiClient = {
      models: {
        async generateContent({ config }) {
          callCount += 1;
          if (config?.systemInstruction) {
            capturedSystemInstruction = config.systemInstruction;
          }
          if (callCount === 1) {
            return {
              text: JSON.stringify({
                goal: 'Check paddy guidance',
                steps: ['Search agricultural knowledge'],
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
                          id: 'kb-1',
                          name: 'search_agricultural_knowledge',
                          args: { query: 'paddy water management', crop: 'paddy' },
                        },
                      },
                    ],
                  },
                },
              ],
              functionCalls: [
                {
                  id: 'kb-1',
                  name: 'search_agricultural_knowledge',
                  args: { query: 'paddy water management', crop: 'paddy' },
                },
              ],
            };
          }
          return {
            candidates: [
              {
                content: {
                  role: 'model',
                  parts: [{ text: 'Maintain shallow submergence in paddy.' }],
                },
              },
            ],
            functionCalls: [],
            text: 'Maintain shallow submergence in paddy.',
          };
        },
      },
    };

    const result = await runFarmingAgent(
      {
        question: 'What is recommended paddy water management?',
        language: 'en',
      },
      {
        aiClient: mockAiClient,
        userContext: { userId: 'auth-farmer-uuid-77', userClient: mockClient },
      },
    );

    assert.match(
      capturedSystemInstruction,
      /Invoke search_farmer_case_history ONLY when the farmer explicitly asks/i,
    );
    assert.equal(
      result.trace.toolCalls.some((t) => t.toolName === 'search_farmer_case_history'),
      false,
    );
    assert.equal(mockClient.operations.length, 0);
  });
});

describe('Case-history rate limiting (Stage 3C)', () => {
  it('defines expected default IP and per-user rate limits', () => {
    assert.equal(DEFAULT_CASE_RATE_LIMITS.windowMs, 15 * 60 * 1000);
    assert.deepEqual(DEFAULT_CASE_RATE_LIMITS.ip, { get: 120, post: 30, delete: 30 });
    assert.deepEqual(DEFAULT_CASE_RATE_LIMITS.user, { get: 60, post: 10, delete: 10 });
  });

  it('enforces IP rate limits before authentication for GET, POST, and DELETE without double-counting', async () => {
    const mockClient = createMockSupabaseUserClient({
      onSelect: () => ({ data: [], error: null }),
      onInsert: (row) => ({
        data: {
          id: '66666666-6666-4666-8666-666666666666',
          ...row,
          created_at: '2026-12-08T10:00:00.000Z',
        },
        error: null,
      }),
      onDelete: () => ({
        data: [{ id: '66666666-6666-4666-8666-666666666666' }],
        error: null,
      }),
    });

    const app = createApp({
      trustProxy: 1,
      caseRateLimits: {
        ip: { get: 2, post: 2, delete: 2 },
        user: { get: 10, post: 10, delete: 10 },
      },
      verifyToken: async (token) => {
        if (token === 'token-user-a') return { id: 'farmer-a-uuid', is_anonymous: true };
        if (token === 'token-user-b') return { id: 'farmer-b-uuid', is_anonymous: true };
        const err = new Error('Invalid token');
        err.statusCode = 401;
        throw err;
      },
      userClientFactory: () => mockClient,
    });

    const server = app.listen(0);
    await new Promise((resolve) => server.once('listening', resolve));
    const { port } = server.address();
    const baseUrl = `http://127.0.0.1:${port}`;

    try {
      // GET IP limit (2 requests allowed across different users from same IP, 3rd returns 429)
      const g1 = await fetch(`${baseUrl}/api/cases`, {
        headers: { Authorization: 'Bearer token-user-a', 'X-Forwarded-For': '203.0.113.50' },
      });
      const g2 = await fetch(`${baseUrl}/api/cases`, {
        headers: { Authorization: 'Bearer token-user-b', 'X-Forwarded-For': '203.0.113.50' },
      });
      const g3 = await fetch(`${baseUrl}/api/cases`, {
        headers: { Authorization: 'Bearer token-user-b', 'X-Forwarded-For': '203.0.113.50' },
      });

      assert.equal(g1.status, 200);
      assert.equal(g2.status, 200);
      assert.equal(g3.status, 429);
      assert.ok(g1.headers.get('ratelimit') || g1.headers.get('ratelimit-policy'));
      assert.equal(g1.headers.get('x-ratelimit-limit'), null);
      const g3Body = await g3.text();
      assert.equal(JSON.parse(g3Body).status, 'error');
      assert.ok(!g3Body.includes('203.0.113.50'));
      assert.ok(!g3Body.includes('farmer-'));
      assert.ok(!g3Body.includes('token-user-'));

      // Invalid-auth traffic is also protected by IP limiter before auth
      const invalid1 = await fetch(`${baseUrl}/api/cases`, {
        headers: { Authorization: 'Bearer bad-token', 'X-Forwarded-For': '203.0.113.51' },
      });
      const invalid2 = await fetch(`${baseUrl}/api/cases`, {
        headers: { Authorization: 'Bearer bad-token', 'X-Forwarded-For': '203.0.113.51' },
      });
      const invalid3 = await fetch(`${baseUrl}/api/cases`, {
        headers: { Authorization: 'Bearer bad-token', 'X-Forwarded-For': '203.0.113.51' },
      });
      assert.equal(invalid1.status, 401);
      assert.equal(invalid2.status, 401);
      assert.equal(invalid3.status, 429);

      // POST IP limit (independent counter from GET)
      const postPayload = {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer token-user-a',
          'X-Forwarded-For': '203.0.113.52',
        },
        body: JSON.stringify({
          crop: 'paddy',
          location: 'Warangal',
          question: 'Paddy water question?',
          answer: 'Use AWD.',
          language: 'en',
          consent: true,
        }),
      };
      const p1 = await fetch(`${baseUrl}/api/cases`, postPayload);
      const p2 = await fetch(`${baseUrl}/api/cases`, postPayload);
      const p3 = await fetch(`${baseUrl}/api/cases`, postPayload);
      assert.equal(p1.status, 201);
      assert.equal(p2.status, 201);
      assert.equal(p3.status, 429);

      // DELETE IP limit (independent counter from GET and POST)
      const delUrl = `${baseUrl}/api/cases/66666666-6666-4666-8666-666666666666`;
      const delHeaders = {
        Authorization: 'Bearer token-user-a',
        'X-Forwarded-For': '203.0.113.52',
      };
      const d1 = await fetch(delUrl, { method: 'DELETE', headers: delHeaders });
      const d2 = await fetch(delUrl, { method: 'DELETE', headers: delHeaders });
      const d3 = await fetch(delUrl, { method: 'DELETE', headers: delHeaders });
      assert.equal(d1.status, 200);
      assert.equal(d2.status, 200);
      assert.equal(d3.status, 429);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });

  it('enforces independent per-user rate limits for GET, POST, and DELETE using verified req.user.id', async () => {
    const mockClient = createMockSupabaseUserClient({
      onSelect: () => ({ data: [], error: null }),
      onInsert: (row) => ({
        data: {
          id: '77777777-7777-4777-8777-777777777777',
          ...row,
          created_at: '2026-12-08T10:00:00.000Z',
        },
        error: null,
      }),
      onDelete: () => ({
        data: [{ id: '77777777-7777-4777-8777-777777777777' }],
        error: null,
      }),
    });

    const app = createApp({
      caseRateLimits: {
        ip: { get: 100, post: 100, delete: 100 },
        user: { get: 2, post: 2, delete: 2 },
      },
      verifyToken: async (token) => {
        if (token === 'jwt-farmer-1') return { id: 'secret-user-id-1', is_anonymous: true };
        if (token === 'jwt-farmer-2') return { id: 'secret-user-id-2', is_anonymous: true };
        const err = new Error('Unauthorized');
        err.statusCode = 401;
        throw err;
      },
      userClientFactory: () => mockClient,
    });

    const server = app.listen(0);
    await new Promise((resolve) => server.once('listening', resolve));
    const { port } = server.address();
    const baseUrl = `http://127.0.0.1:${port}`;

    try {
      // GET per-user limit: User 1 hits 429 on 3rd request, User 2 still gets 200 from same IP
      assert.equal((await fetch(`${baseUrl}/api/cases`, { headers: { Authorization: 'Bearer jwt-farmer-1' } })).status, 200);
      assert.equal((await fetch(`${baseUrl}/api/cases`, { headers: { Authorization: 'Bearer jwt-farmer-1' } })).status, 200);
      const get429 = await fetch(`${baseUrl}/api/cases`, { headers: { Authorization: 'Bearer jwt-farmer-1' } });
      assert.equal(get429.status, 429);
      const get429Text = await get429.text();
      assert.ok(!get429Text.includes('secret-user-id-1'));
      assert.ok(!get429Text.includes('jwt-farmer-1'));
      assert.equal((await fetch(`${baseUrl}/api/cases`, { headers: { Authorization: 'Bearer jwt-farmer-2' } })).status, 200);

      // POST per-user limit: User 1 hits 429 on 3rd POST, User 2 still gets 201 from same IP
      const makePost = (token) =>
        fetch(`${baseUrl}/api/cases`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            crop: 'cotton',
            location: 'Adilabad',
            question: 'Cotton drainage question?',
            answer: 'Open furrows.',
            language: 'en',
            consent: true,
          }),
        });
      assert.equal((await makePost('jwt-farmer-1')).status, 201);
      assert.equal((await makePost('jwt-farmer-1')).status, 201);
      assert.equal((await makePost('jwt-farmer-1')).status, 429);
      assert.equal((await makePost('jwt-farmer-2')).status, 201);

      // DELETE per-user limit: User 1 hits 429 on 3rd DELETE, User 2 still gets 200 from same IP
      const makeDelete = (token) =>
        fetch(`${baseUrl}/api/cases/77777777-7777-4777-8777-777777777777`, {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${token}` },
        });
      assert.equal((await makeDelete('jwt-farmer-1')).status, 200);
      assert.equal((await makeDelete('jwt-farmer-1')).status, 200);
      assert.equal((await makeDelete('jwt-farmer-1')).status, 429);
      assert.equal((await makeDelete('jwt-farmer-2')).status, 200);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });
});
