import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import { queryFarmingAgent } from '../src/services/agentApi.js';
import { AuthRequiredError, authorizedJsonRequest } from '../src/services/apiRequest.js';
import {
  deleteFarmerCase,
  getFarmerCases,
  saveFarmerCase,
} from '../src/services/caseApi.js';
import { createBrowserAuthManager } from '../src/services/supabaseClient.js';

const originalFetch = globalThis.fetch;

function trackSignalListeners(signal) {
  let activeAbortListeners = 0;
  let addedCount = 0;
  let removedCount = 0;
  const origAdd = signal.addEventListener.bind(signal);
  const origRemove = signal.removeEventListener.bind(signal);

  signal.addEventListener = (type, listener, options) => {
    if (type === 'abort') {
      addedCount += 1;
      activeAbortListeners += 1;
    }
    return origAdd(type, listener, options);
  };

  signal.removeEventListener = (type, listener, options) => {
    if (type === 'abort') {
      removedCount += 1;
      activeAbortListeners = Math.max(0, activeAbortListeners - 1);
    }
    return origRemove(type, listener, options);
  };

  return {
    get activeAbortListeners() {
      return activeAbortListeners;
    },
    get addedCount() {
      return addedCount;
    },
    get removedCount() {
      return removedCount;
    },
  };
}

afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe('Abort-aware token retrieval & auth enforcement', () => {
  it('resolves token provider, attaches Bearer header, and removes abort listener', async () => {
    let capturedHeaders = null;
    globalThis.fetch = async (_url, init) => {
      capturedHeaders = init.headers;
      return new Response(JSON.stringify({ status: 'ok', answer: 'Done', language: 'en', trace: {} }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    };

    const controller = new AbortController();
    const tracker = trackSignalListeners(controller.signal);

    const payload = await queryFarmingAgent({
      question: 'Paddy irrigation advice?',
      language: 'en',
      signal: controller.signal,
      tokenProvider: async () => 'resolved-jwt-token',
    });

    assert.equal(payload.answer, 'Done');
    assert.equal(capturedHeaders.Authorization, 'Bearer resolved-jwt-token');
    assert.equal(tracker.addedCount, 1);
    assert.equal(tracker.removedCount, 1);
    assert.equal(tracker.activeAbortListeners, 0);
  });

  it('handles token provider rejection safely, cleans up abort listener, and makes zero fetch calls', async () => {
    let fetchCalls = 0;
    globalThis.fetch = async () => {
      fetchCalls += 1;
      return new Response('{}', { status: 200 });
    };

    const controller = new AbortController();
    const tracker = trackSignalListeners(controller.signal);

    await assert.rejects(
      () =>
        authorizedJsonRequest('/api/agent/query', {
          method: 'POST',
          body: { question: 'Test', language: 'en' },
          signal: controller.signal,
          requireAuth: true,
          tokenProvider: async () => {
            throw new Error('Auth check failed for Bearer eyJhbGciOiJIUzI1NiJ9.payload.sig');
          },
        }),
      (err) => {
        assert.equal(err.message.includes('eyJ'), false);
        assert.match(err.message, /\[REDACTED\]/);
        return true;
      },
    );

    assert.equal(fetchCalls, 0);
    assert.equal(tracker.removedCount, tracker.addedCount);
    assert.equal(tracker.activeAbortListeners, 0);
  });

  it('rejects immediately with AbortError before calling tokenProvider or fetch if signal is pre-aborted', async () => {
    let tokenCalls = 0;
    let fetchCalls = 0;
    globalThis.fetch = async () => {
      fetchCalls += 1;
      return new Response('{}', { status: 200 });
    };

    const controller = new AbortController();
    controller.abort();
    const tracker = trackSignalListeners(controller.signal);

    await assert.rejects(
      () =>
        authorizedJsonRequest('/api/agent/query', {
          method: 'POST',
          body: { question: 'Paddy?', language: 'en' },
          signal: controller.signal,
          requireAuth: true,
          tokenProvider: async () => {
            tokenCalls += 1;
            return 'should-not-run';
          },
        }),
      (err) => err?.name === 'AbortError',
    );

    assert.equal(tokenCalls, 0);
    assert.equal(fetchCalls, 0);
    assert.equal(tracker.addedCount, 0);
    assert.equal(tracker.activeAbortListeners, 0);
  });

  it('rejects promptly with AbortError when aborted while token retrieval is pending and never calls fetch', async () => {
    let fetchCalls = 0;
    globalThis.fetch = async () => {
      fetchCalls += 1;
      return new Response('{}', { status: 200 });
    };

    let rejectPendingToken;
    const pendingTokenPromise = new Promise((_resolve, reject) => {
      rejectPendingToken = reject;
    });

    const controller = new AbortController();
    const tracker = trackSignalListeners(controller.signal);

    const requestPromise = queryFarmingAgent({
      question: 'Cotton pest question?',
      language: 'en',
      signal: controller.signal,
      tokenProvider: () => pendingTokenPromise,
    });

    controller.abort();

    await assert.rejects(requestPromise, (err) => err?.name === 'AbortError');
    assert.equal(fetchCalls, 0);
    assert.equal(tracker.addedCount, 1);
    assert.equal(tracker.removedCount, 1);
    assert.equal(tracker.activeAbortListeners, 0);

    // Late rejection of orphaned token provider promise must not cause unhandled rejection
    rejectPendingToken(new Error('Late auth network error'));
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.equal(fetchCalls, 0);
  });

  it('never starts fetch if signal aborts right as tokenProvider resolves', async () => {
    let fetchCalls = 0;
    globalThis.fetch = async () => {
      fetchCalls += 1;
      return new Response('{}', { status: 200 });
    };

    const controller = new AbortController();
    await assert.rejects(
      () =>
        authorizedJsonRequest('/api/cases', {
          method: 'GET',
          signal: controller.signal,
          requireAuth: true,
          tokenProvider: async () => {
            controller.abort();
            return 'jwt-after-abort';
          },
        }),
      (err) => err?.name === 'AbortError',
    );

    assert.equal(fetchCalls, 0);
  });

  it('rejects missing or whitespace-only authentication before sending API requests for agent and cases', async () => {
    let fetchCalls = 0;
    globalThis.fetch = async () => {
      fetchCalls += 1;
      return new Response('{}', { status: 200 });
    };

    for (const emptyToken of [null, '', '   ']) {
      await assert.rejects(
        () =>
          queryFarmingAgent({
            question: 'Chilli leaf curl?',
            language: 'en',
            tokenProvider: async () => emptyToken,
          }),
        (err) => err instanceof AuthRequiredError && err.code === 'AUTH_REQUIRED',
      );

      await assert.rejects(
        () => getFarmerCases({ tokenProvider: async () => emptyToken }),
        (err) => err instanceof AuthRequiredError && err.code === 'AUTH_REQUIRED',
      );

      await assert.rejects(
        () =>
          saveFarmerCase({
            crop: 'chilli',
            location: 'Guntur',
            question: 'Chilli question?',
            answer: 'Chilli advice.',
            language: 'en',
            consent: true,
            tokenProvider: async () => emptyToken,
          }),
        (err) => err instanceof AuthRequiredError && err.code === 'AUTH_REQUIRED',
      );

      await assert.rejects(
        () =>
          deleteFarmerCase({
            caseId: 'case-1',
            tokenProvider: async () => emptyToken,
          }),
        (err) => err instanceof AuthRequiredError && err.code === 'AUTH_REQUIRED',
      );
    }

    assert.equal(fetchCalls, 0);
  });

  it('keeps getAccessToken backward-compatible while honoring optional AbortSignal', async () => {
    let getSessionCalls = 0;
    const manager = createBrowserAuthManager({
      url: 'https://example.supabase.co',
      publishableKey: 'sb_publishable_test',
      clientFactory: () => ({
        auth: {
          async getSession() {
            getSessionCalls += 1;
            return { data: { session: { access_token: 'session-jwt' } }, error: null };
          },
          async signInAnonymously() {
            return { data: { session: null }, error: null };
          },
          onAuthStateChange() {
            return { data: { subscription: { unsubscribe() {} } } };
          },
        },
      }),
    });

    assert.equal(await manager.getAccessToken(), 'session-jwt');
    assert.equal(getSessionCalls, 1);

    const aborted = new AbortController();
    aborted.abort();
    await assert.rejects(
      () => manager.getAccessToken({ signal: aborted.signal }),
      (err) => err?.name === 'AbortError',
    );
    assert.equal(getSessionCalls, 1);
  });
});
