import assert from 'node:assert/strict';
import { after, afterEach, before, describe, it } from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import {
  deleteFarmerCase,
  getFarmerCases,
  saveFarmerCase,
} from '../src/services/caseApi.js';
import {
  detectSupportedCrop,
  getLocalizedApiError,
  historyReducer,
  INITIAL_HISTORY_STATE,
} from '../src/utils/caseHelpers.js';

const originalFetch = globalThis.fetch;

let vite;
let i18n;
let App;
let AgentAssistant;
let SaveAdviceSection;
let FarmerCaseHistory;
let SafeMarkdown;

before(async () => {
  vite = await createServer({
    server: { middlewareMode: true },
    appType: 'custom',
    logLevel: 'silent',
  });
  i18n = (await vite.ssrLoadModule('/src/i18n.js')).default;
  App = (await vite.ssrLoadModule('/src/App.jsx')).default;
  AgentAssistant = (await vite.ssrLoadModule('/src/components/AgentAssistant.jsx')).default;
  SaveAdviceSection = (await vite.ssrLoadModule('/src/components/SaveAdviceSection.jsx')).default;
  FarmerCaseHistory = (await vite.ssrLoadModule('/src/components/FarmerCaseHistory.jsx')).default;
  SafeMarkdown = (await vite.ssrLoadModule('/src/components/SafeMarkdown.jsx')).default;
});

afterEach(() => {
  globalThis.fetch = originalFetch;
});

after(async () => {
  await vite?.close();
});

describe('Frontend caseApi service & authentication enforcement', () => {
  it('blocks saveFarmerCase and makes zero HTTP requests when consent is not true', async () => {
    let fetchCalls = 0;
    globalThis.fetch = async () => {
      fetchCalls += 1;
      return new Response('{}', { status: 200 });
    };

    await assert.rejects(
      () =>
        saveFarmerCase({
          crop: 'paddy',
          location: 'Warangal',
          question: 'Paddy question?',
          answer: 'Paddy answer.',
          language: 'en',
          consent: false,
          tokenProvider: async () => 'jwt-123',
        }),
      /Explicit consent is required/i,
    );
    assert.equal(fetchCalls, 0);
  });

  it('sends Authorization Bearer header on GET, POST, and DELETE without sending user_id or consent_at', async () => {
    const requests = [];
    globalThis.fetch = async (url, init) => {
      requests.push({
        url: String(url),
        method: init.method,
        headers: init.headers,
        body: init.body ? JSON.parse(init.body) : undefined,
      });

      if (init.method === 'GET') {
        return new Response(JSON.stringify({ status: 'ok', cases: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (init.method === 'POST') {
        return new Response(
          JSON.stringify({
            status: 'ok',
            case: {
              id: 'case-1',
              crop: 'chilli',
              location: 'Guntur',
              question: 'Chilli leaf curl?',
              answer: 'Monitor thrips.',
              language: 'en',
              consent_at: '2026-12-08T10:00:00.000Z',
              created_at: '2026-12-08T10:00:00.000Z',
            },
          }),
          { status: 201, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(JSON.stringify({ status: 'ok', deletedId: 'case-1' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    };

    const tokenProvider = async () => 'anon-session-jwt';

    const list = await getFarmerCases({ limit: 10, tokenProvider });
    assert.deepEqual(list, []);

    const saved = await saveFarmerCase({
      crop: 'chilli',
      location: 'Guntur',
      question: 'Chilli leaf curl?',
      answer: 'Monitor thrips.',
      language: 'en',
      consent: true,
      tokenProvider,
    });
    assert.equal(saved.id, 'case-1');

    const del = await deleteFarmerCase({ caseId: 'case-1', tokenProvider });
    assert.equal(del.deletedId, 'case-1');

    assert.equal(requests.length, 3);
    for (const req of requests) {
      assert.equal(req.headers.Authorization, 'Bearer anon-session-jwt');
    }
    assert.equal(requests[1].body.consent, true);
    assert.equal('user_id' in requests[1].body, false);
    assert.equal('consent_at' in requests[1].body, false);
  });

  it('handles missing auth token, HTTP errors, and malformed JSON safely', async () => {
    await assert.rejects(
      () => getFarmerCases({ tokenProvider: async () => null }),
      (err) => err?.code === 'AUTH_REQUIRED',
    );

    globalThis.fetch = async () =>
      new Response(JSON.stringify({ status: 'error', message: 'Too many requests.' }), {
        status: 429,
        headers: { 'Content-Type': 'application/json' },
      });

    await assert.rejects(
      () => getFarmerCases({ tokenProvider: async () => 'jwt-123' }),
      /Too many requests/,
    );

    globalThis.fetch = async () => new Response('not-json', { status: 502 });

    await assert.rejects(
      () => getFarmerCases({ tokenProvider: async () => 'jwt-123' }),
      /status 502/,
    );
  });
});

describe('SaveAdviceSection & FarmerCaseHistory UI rendering and translations', () => {
  it('renders Save checkbox unchecked by default and Save button disabled until consent is checked', async () => {
    await i18n.changeLanguage('en');

    const html = renderToStaticMarkup(
      React.createElement(SaveAdviceSection, {
        advisory: {
          id: 'adv-1',
          question: 'My chilli leaves are curling.',
          answer: 'Inspect for thrips or mites.',
          crop: 'chilli',
          location: 'Guntur',
          language: 'en',
        },
        authStatus: 'authenticated',
      }),
    );

    assert.match(html, /Save this advice/);
    assert.match(html, /type="checkbox"/);
    assert.equal(html.includes('checked=""'), false);
    assert.match(html, /<button[^>]*disabled=""[^>]*>Save to my history<\/button>/);
  });

  it('renders FarmerCaseHistory and SaveAdviceSection in English, Hindi, and Telugu', async () => {
    const requiredKeys = [
      'saveAdviceTitle',
      'saveToHistory',
      'consentExplanation',
      'mySavedCases',
      'viewPreviousCases',
      'deleteCase',
      'confirmDeletionMessage',
      'savedSuccess',
      'loadingCases',
      'noSavedCases',
      'authRequired',
      'networkError',
      'retry',
      'cancel',
      'navAssistant',
      'navSavedCases',
      'navStatus',
      'themeToggleToDark',
      'themeToggleToLight',
      'heroTitle',
      'heroDescription',
      'heroPrimaryCta',
      'loadingHelperNote',
      'historySubtitle',
      'statusSubtitle',
      'footerNote',
    ];

    for (const lng of ['en', 'hi', 'te']) {
      await i18n.changeLanguage(lng);
      for (const key of requiredKeys) {
        const val = i18n.t(key);
        assert.ok(typeof val === 'string' && val.trim().length > 0, `Missing ${lng}.${key}`);
      }
      for (const crop of ['paddy', 'cotton', 'chilli', 'groundnut', 'maize']) {
        const cropLabel = i18n.t(`crops.${crop}`);
        assert.ok(typeof cropLabel === 'string' && cropLabel.trim().length > 0);
      }

      const historyHtml = renderToStaticMarkup(
        React.createElement(FarmerCaseHistory, {
          authStatus: 'authenticated',
          authSessionKey: 'authenticated:u1',
          latestSavedCase: null,
        }),
      );
      assert.ok(historyHtml.includes(i18n.t('mySavedCases')));
      assert.ok(historyHtml.includes(i18n.t('viewPreviousCases')));
    }
  });

  it('keeps single language selector in header, removes assistant duplicate, and defaults to light theme', async () => {
    await i18n.changeLanguage('en');
    const appHtml = renderToStaticMarkup(React.createElement(App));
    const assistantHtml = renderToStaticMarkup(
      React.createElement(AgentAssistant, { authStatus: 'authenticated' }),
    );

    assert.equal(appHtml.match(/class="lang-switcher"/g)?.length ?? 0, 1);
    assert.equal(appHtml.includes('class="theme-toggle-btn"'), true);
    assert.equal(appHtml.includes(i18n.t('themeToggleToDark')), true);
    assert.equal(assistantHtml.includes('workspace-lang-picker'), false);
  });

  it('blocks unsafe Markdown link schemes and renders https links with noopener noreferrer', () => {
    const safeHtml = renderToStaticMarkup(
      React.createElement(SafeMarkdown, {
        text: 'See [PJTAU](https://pjtau.edu.in/) and [bad](javascript:alert(1)) <script>x</script>',
      }),
    );

    assert.match(safeHtml, /href="https:\/\/pjtau\.edu\.in\/"/);
    assert.match(safeHtml, /rel="noopener noreferrer"/);
    assert.equal(safeHtml.includes('javascript:'), false);
    assert.equal(safeHtml.includes('<script>'), false);
  });
});

describe('Case history state transitions, crop detection & auth clearing', () => {
  it('handles loading, empty, delete confirmation, deletion, and auth reset cleanly', () => {
    let state = historyReducer(INITIAL_HISTORY_STATE, { type: 'LOAD_START' });
    assert.equal(state.isOpen, true);
    assert.equal(state.loading, true);

    state = historyReducer(state, { type: 'LOAD_SUCCESS', cases: [] });
    assert.equal(state.loading, false);
    assert.equal(state.hasLoaded, true);
    assert.deepEqual(state.cases, []);

    const sampleCase = {
      id: 'case-uuid-1',
      crop: 'paddy',
      location: 'Warangal',
      question: 'Paddy AWD?',
      answer: 'Use shallow flooding.',
      language: 'en',
      created_at: '2026-12-08T10:00:00.000Z',
    };

    state = historyReducer(state, { type: 'PREPEND_SAVED', savedCase: sampleCase });
    assert.equal(state.cases.length, 1);

    state = historyReducer(state, { type: 'ASK_DELETE', caseId: 'case-uuid-1' });
    assert.equal(state.confirmDeleteId, 'case-uuid-1');

    state = historyReducer(state, { type: 'CANCEL_DELETE' });
    assert.equal(state.confirmDeleteId, null);

    state = historyReducer(state, { type: 'ASK_DELETE', caseId: 'case-uuid-1' });
    state = historyReducer(state, { type: 'DELETE_START', caseId: 'case-uuid-1' });
    assert.equal(state.deletingId, 'case-uuid-1');

    state = historyReducer(state, { type: 'DELETE_SUCCESS', caseId: 'case-uuid-1' });
    assert.equal(state.deletingId, null);
    assert.equal(state.confirmDeleteId, null);
    assert.deepEqual(state.cases, []);

    // Repopulate then simulate auth change / sign-out reset
    state = historyReducer(state, { type: 'PREPEND_SAVED', savedCase: sampleCase });
    assert.equal(state.cases.length, 1);
    state = historyReducer(state, { type: 'RESET' });
    assert.deepEqual(state, INITIAL_HISTORY_STATE);
  });

  it('detects supported crops across English, Hindi, Telugu and trace tools', () => {
    assert.equal(detectSupportedCrop({ question: 'వరిలో నీటి యాజమాన్యం' }), 'paddy');
    assert.equal(detectSupportedCrop({ question: 'कपास में गुलाबी सुंडी' }), 'cotton');
    assert.equal(
      detectSupportedCrop({
        question: 'My leaves are curling',
        trace: { toolCalls: [{ input: { crop: 'chilli' } }] },
      }),
      'chilli',
    );
    assert.equal(detectSupportedCrop({ question: 'How is the weather today?' }), null);
  });

  it('maps auth and network errors to localized messages', async () => {
    await i18n.changeLanguage('en');
    assert.equal(
      getLocalizedApiError({ code: 'AUTH_REQUIRED' }, i18n.t.bind(i18n)),
      i18n.t('authRequired'),
    );
    assert.equal(
      getLocalizedApiError(new TypeError('Failed to fetch'), i18n.t.bind(i18n)),
      i18n.t('networkError'),
    );
  });
});
