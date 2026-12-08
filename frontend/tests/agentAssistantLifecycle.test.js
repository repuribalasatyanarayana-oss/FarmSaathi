import assert from 'node:assert/strict';
import { after, afterEach, before, beforeEach, describe, it } from 'node:test';
import { createServer } from 'vite';

const originalFetch = globalThis.fetch;
const originalWindow = globalThis.window;

let vite;
let AgentAssistant;
let i18n;

function createHookHarness(tFn, language = 'en') {
  const stateSlots = [];
  const refSlots = [];
  const effectCleanups = [];
  let stateIndex = 0;
  let refIndex = 0;
  let effectIndex = 0;
  let mounted = true;
  let currentProps = {};
  let latestTree = null;

  const harness = {
    useState(initialValue) {
      const idx = stateIndex++;
      if (!(idx in stateSlots)) {
        stateSlots[idx] = typeof initialValue === 'function' ? initialValue() : initialValue;
      }
      const setState = (next) => {
        stateSlots[idx] = typeof next === 'function' ? next(stateSlots[idx]) : next;
      };
      return [stateSlots[idx], setState];
    },
    useRef(initialValue) {
      const idx = refIndex++;
      if (!(idx in refSlots)) {
        refSlots[idx] = { current: initialValue };
      }
      return refSlots[idx];
    },
    useEffect(effectFn) {
      const idx = effectIndex++;
      if (!(idx in effectCleanups)) {
        const cleanup = effectFn();
        effectCleanups[idx] = typeof cleanup === 'function' ? cleanup : () => {};
      }
    },
    useTranslation() {
      return {
        t: tFn,
        i18n: { language },
      };
    },
  };

  function render(props = currentProps) {
    if (!mounted) {
      return latestTree;
    }
    currentProps = props;
    stateIndex = 0;
    refIndex = 0;
    effectIndex = 0;
    globalThis.__agentLifecycleTestHarness = harness;
    latestTree = AgentAssistant(currentProps);
    return latestTree;
  }

  function unmount() {
    mounted = false;
    for (const cleanup of effectCleanups) {
      cleanup?.();
    }
  }

  return { render, unmount };
}

function findElements(node, predicate, results = []) {
  if (!node || typeof node !== 'object') {
    return results;
  }
  if (Array.isArray(node)) {
    for (const child of node) {
      findElements(child, predicate, results);
    }
    return results;
  }
  if (predicate(node)) {
    results.push(node);
  }
  if (node.props && 'children' in node.props) {
    findElements(node.props.children, predicate, results);
  }
  return results;
}

function createControlledTimers() {
  let nextId = 1;
  const timers = new Map();

  return {
    timers,
    windowStub: {
      setTimeout(fn, delay) {
        const id = nextId++;
        timers.set(id, { id, fn, delay, cleared: false });
        return id;
      },
      clearTimeout(id) {
        const entry = timers.get(id);
        if (entry) {
          entry.cleared = true;
        }
      },
    },
  };
}

function createDeferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function createAbortError() {
  return new DOMException('The operation was aborted', 'AbortError');
}

function attachAbortRejection(signal, reject) {
  if (!signal) {
    return () => {};
  }
  if (signal.aborted) {
    reject(createAbortError());
    return () => {};
  }
  const onAbort = () => reject(createAbortError());
  signal.addEventListener('abort', onAbort, { once: true });
  return () => signal.removeEventListener('abort', onAbort);
}

function jsonResponse(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function mountAssistant(props = { authStatus: 'authenticated' }) {
  const harness = createHookHarness(i18n.t.bind(i18n), 'en');
  harness.render(props);

  const getForm = () => {
    const tree = harness.render(props);
    return findElements(tree, (el) => el.type === 'form')[0];
  };

  const getTextarea = () => {
    const tree = harness.render(props);
    return findElements(tree, (el) => el.type === 'textarea')[0];
  };

  const getSubmitButton = () => {
    const tree = harness.render(props);
    return findElements(
      tree,
      (el) => el.type === 'button' && el.props?.type === 'submit',
    )[0];
  };

  const getErrorText = () => {
    const tree = harness.render(props);
    const el = findElements(
      tree,
      (node) => node.type === 'p' && node.props?.role === 'alert',
    )[0];
    return el ? String(el.props.children) : '';
  };

  const getAnswerMarkdownText = () => {
    const tree = harness.render(props);
    const el = findElements(
      tree,
      (node) => node.props && typeof node.props.text === 'string' && node.props.text.length > 0,
    )[0];
    return el ? el.props.text : '';
  };

  return {
    ...harness,
    getForm,
    getTextarea,
    getSubmitButton,
    getErrorText,
    getAnswerMarkdownText,
  };
}

const lifecycleTestVitePlugin = {
  name: 'agent-assistant-lifecycle-test-hooks',
  enforce: 'pre',
  transform(code, id) {
    const normalizedId = id ? id.replace(/\\/g, '/') : '';
    if (normalizedId.endsWith('/src/components/AgentAssistant.jsx')) {
      return code
        .replace(
          /import\s+\{[^}]*\}\s+from\s+['"]react['"];/,
          [
            'const useEffect = (...args) => globalThis.__agentLifecycleTestHarness.useEffect(...args);',
            'const useRef = (...args) => globalThis.__agentLifecycleTestHarness.useRef(...args);',
            'const useState = (...args) => globalThis.__agentLifecycleTestHarness.useState(...args);',
          ].join('\n'),
        )
        .replace(
          /import\s+\{\s*useTranslation\s*\}\s+from\s+['"]react-i18next['"];/,
          'const useTranslation = (...args) => globalThis.__agentLifecycleTestHarness.useTranslation(...args);',
        );
    }
    if (normalizedId.endsWith('/src/services/supabaseClient.js')) {
      return [
        'export const BROWSER_AUTH_OPTIONS = Object.freeze({',
        '  auth: Object.freeze({ persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }),',
        '});',
        'export function createBrowserAuthManager() {',
        '  return {',
        '    client: null,',
        '    isConfigured: true,',
        '    ensureAnonymousSession,',
        '    getAccessToken,',
        '    subscribeToAuthChanges,',
        '  };',
        '}',
        'export const supabase = null;',
        'export const isSupabaseAuthConfigured = true;',
        'export async function ensureAnonymousSession() {',
        "  return { status: 'authenticated', session: { access_token: 'test-anon-token', user: { id: 'test-user' } }, error: null };",
        '}',
        'export async function getAccessToken() {',
        "  return 'test-anon-token';",
        '}',
        'export function subscribeToAuthChanges() {',
        '  return () => {};',
        '}',
      ].join('\n');
    }
    return null;
  },
};

before(async () => {
  vite = await createServer({
    server: { middlewareMode: true },
    appType: 'custom',
    logLevel: 'silent',
    plugins: [lifecycleTestVitePlugin],
  });
  i18n = (await vite.ssrLoadModule('/src/i18n.js')).default;
  await i18n.changeLanguage('en');
  AgentAssistant = (await vite.ssrLoadModule('/src/components/AgentAssistant.jsx')).default;
});

beforeEach(() => {
  const { windowStub } = createControlledTimers();
  globalThis.window = windowStub;
});

afterEach(() => {
  globalThis.fetch = originalFetch;
  globalThis.window = originalWindow;
  delete globalThis.__agentLifecycleTestHarness;
});

after(async () => {
  await vite?.close();
});

describe('AgentAssistant request loading & AbortController lifecycle', () => {
  it('resets loading after a successful request and allows subsequent submissions', async () => {
    let callCount = 0;
    globalThis.fetch = async (url, init) => {
      assert.equal(String(url), '/api/agent/query');
      assert.equal(init.headers.Authorization, 'Bearer test-anon-token');
      callCount += 1;
      return jsonResponse({
        status: 'ok',
        answer: `Advisory response #${callCount}`,
        language: 'en',
        trace: { toolCalls: [] },
      });
    };

    const ui = mountAssistant();

    // First submission
    ui.getTextarea().props.onChange({ target: { value: 'How to manage paddy sheath blight?' } });
    const firstSubmit = ui.getForm().props.onSubmit({ preventDefault() {} });
    assert.equal(ui.getSubmitButton().props.disabled, true);
    assert.equal(ui.getSubmitButton().props.children, i18n.t('askingAgent'));

    await firstSubmit;

    assert.equal(ui.getAnswerMarkdownText(), 'Advisory response #1');
    assert.equal(ui.getSubmitButton().props.disabled, false);
    assert.equal(ui.getSubmitButton().props.children, i18n.t('askAgent'));
    assert.equal(ui.getTextarea().props.disabled, false);

    // Second submission succeeds cleanly as well
    ui.getTextarea().props.onChange({ target: { value: 'What about cotton bollworm?' } });
    const secondSubmit = ui.getForm().props.onSubmit({ preventDefault() {} });
    assert.equal(ui.getSubmitButton().props.disabled, true);

    await secondSubmit;

    assert.equal(callCount, 2);
    assert.equal(ui.getAnswerMarkdownText(), 'Advisory response #2');
    assert.equal(ui.getSubmitButton().props.disabled, false);
    assert.equal(ui.getSubmitButton().props.children, i18n.t('askAgent'));

    ui.unmount();
  });

  it('resets loading after a failed request and preserves the previous answer', async () => {
    let callCount = 0;
    globalThis.fetch = async (url) => {
      assert.equal(String(url), '/api/agent/query');
      callCount += 1;
      if (callCount === 1) {
        return jsonResponse({
          status: 'ok',
          answer: 'Initial paddy advice.',
          language: 'en',
          trace: { toolCalls: [] },
        });
      }
      return jsonResponse({ status: 'error', message: 'Upstream service unavailable.' }, 502);
    };

    const ui = mountAssistant();

    ui.getTextarea().props.onChange({ target: { value: 'Initial paddy question' } });
    await ui.getForm().props.onSubmit({ preventDefault() {} });
    assert.equal(ui.getAnswerMarkdownText(), 'Initial paddy advice.');
    assert.equal(ui.getSubmitButton().props.disabled, false);

    ui.getTextarea().props.onChange({ target: { value: 'Follow-up cotton question' } });
    await ui.getForm().props.onSubmit({ preventDefault() {} });

    assert.equal(callCount, 2);
    assert.equal(ui.getErrorText(), 'Upstream service unavailable.');
    assert.equal(ui.getAnswerMarkdownText(), 'Initial paddy advice.');
    assert.equal(ui.getSubmitButton().props.disabled, false);
    assert.equal(ui.getSubmitButton().props.children, i18n.t('askAgent'));

    ui.unmount();
  });

  it('resets loading and clears timeout timer when the 45-second timeout triggers', async () => {
    const controlled = createControlledTimers();
    globalThis.window = controlled.windowStub;

    const fetchStarted = createDeferred();
    let activeSignal = null;
    let detachAbort = () => {};

    globalThis.fetch = (url, init) => {
      assert.equal(String(url), '/api/agent/query');
      activeSignal = init.signal;
      fetchStarted.resolve();
      return new Promise((_resolve, reject) => {
        detachAbort = attachAbortRejection(init.signal, reject);
      });
    };

    const ui = mountAssistant();
    ui.getTextarea().props.onChange({ target: { value: 'Will it rain in Guntur tomorrow?' } });

    const submitPromise = ui.getForm().props.onSubmit({ preventDefault() {} });
    assert.equal(ui.getSubmitButton().props.disabled, true);
    assert.equal(ui.getSubmitButton().props.children, i18n.t('askingAgent'));

    await fetchStarted.promise;

    const timeoutEntry = [...controlled.timers.values()][0];
    assert.equal(timeoutEntry.delay, 45_000);
    timeoutEntry.fn();

    await submitPromise;
    detachAbort();

    assert.equal(activeSignal?.aborted, true);
    assert.equal(timeoutEntry.cleared, true);
    assert.equal(ui.getErrorText(), i18n.t('agentRequestTimeout'));
    assert.equal(ui.getSubmitButton().props.disabled, false);
    assert.equal(ui.getSubmitButton().props.children, i18n.t('askAgent'));

    ui.unmount();
  });

  it('does not let a cancelled request reset loading state for a newer active request', async () => {
    const requests = [];
    const registered = [createDeferred(), createDeferred()];

    globalThis.fetch = (url, init) => {
      assert.equal(String(url), '/api/agent/query');
      const deferred = createDeferred();
      const detachAbort = attachAbortRejection(init.signal, deferred.reject);
      const slot = requests.length;
      requests.push({ signal: init.signal, deferred, detachAbort });
      registered[slot]?.resolve();
      return deferred.promise;
    };

    const ui = mountAssistant();
    ui.getTextarea().props.onChange({ target: { value: 'First question' } });
    const firstSubmit = ui.getForm().props.onSubmit({ preventDefault() {} });
    assert.equal(ui.getSubmitButton().props.disabled, true);
    await registered[0].promise;

    // Trigger a newer request while the first is still pending
    ui.getTextarea().props.onChange({ target: { value: 'Second question' } });
    const secondSubmit = ui.getForm().props.onSubmit({ preventDefault() {} });
    await registered[1].promise;

    assert.equal(requests.length, 2);
    assert.equal(requests[0].signal.aborted, true);
    assert.equal(requests[1].signal.aborted, false);

    // First cancelled request settles first
    await firstSubmit;
    requests[0].detachAbort();

    // Newer request must still keep loading=true (form disabled)
    assert.equal(ui.getSubmitButton().props.disabled, true);
    assert.equal(ui.getSubmitButton().props.children, i18n.t('askingAgent'));

    // Now finish the newer request
    requests[1].deferred.resolve(
      jsonResponse({
        status: 'ok',
        answer: 'Second answer',
        language: 'en',
        trace: { toolCalls: [] },
      }),
    );
    await secondSubmit;
    requests[1].detachAbort();

    assert.equal(ui.getAnswerMarkdownText(), 'Second answer');
    assert.equal(ui.getSubmitButton().props.disabled, false);
    assert.equal(ui.getSubmitButton().props.children, i18n.t('askAgent'));

    ui.unmount();
  });

  it('prevents a previous resolved request completing late from unlocking a newer request form', async () => {
    const deferreds = [createDeferred(), createDeferred()];
    const registered = [createDeferred(), createDeferred()];
    let idx = 0;

    globalThis.fetch = (url) => {
      assert.equal(String(url), '/api/agent/query');
      const slot = idx++;
      registered[slot].resolve();
      return deferreds[slot].promise;
    };

    const ui = mountAssistant();
    ui.getTextarea().props.onChange({ target: { value: 'Earlier slow question' } });
    const firstSubmit = ui.getForm().props.onSubmit({ preventDefault() {} });
    assert.equal(ui.getSubmitButton().props.disabled, true);
    await registered[0].promise;

    // Newer request starts while earlier request's fetch ignored abort and will still resolve
    ui.getTextarea().props.onChange({ target: { value: 'Newer active question' } });
    const secondSubmit = ui.getForm().props.onSubmit({ preventDefault() {} });
    assert.equal(ui.getSubmitButton().props.disabled, true);
    await registered[1].promise;

    // Earlier request finishes late with a payload after newer request started
    deferreds[0].resolve(
      jsonResponse({
        status: 'ok',
        answer: 'Stale first answer',
        language: 'en',
        trace: { toolCalls: [] },
      }),
    );
    await firstSubmit;

    // Newer request is still in-flight: answer must not overwrite, form must stay locked
    assert.equal(ui.getAnswerMarkdownText(), '');
    assert.equal(ui.getSubmitButton().props.disabled, true);
    assert.equal(ui.getSubmitButton().props.children, i18n.t('askingAgent'));

    // Complete newer request
    deferreds[1].resolve(
      jsonResponse({
        status: 'ok',
        answer: 'Fresh second answer',
        language: 'en',
        trace: { toolCalls: [] },
      }),
    );
    await secondSubmit;

    assert.equal(ui.getAnswerMarkdownText(), 'Fresh second answer');
    assert.equal(ui.getSubmitButton().props.disabled, false);
    assert.equal(ui.getSubmitButton().props.children, i18n.t('askAgent'));

    ui.unmount();
  });
});
