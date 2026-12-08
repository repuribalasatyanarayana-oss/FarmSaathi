import assert from 'node:assert/strict';
import { after, afterEach, before, beforeEach, describe, it } from 'node:test';
import { createServer } from 'vite';
import {
  getMatchingNativeVoices,
  loadVoicesWithWait,
  resolveSpeechLanguage,
  selectNativeVoice,
  splitTextForSpeech,
  stripMarkdownForSpeech,
} from '../src/utils/speechUtils.js';

const originalFetch = globalThis.fetch;
const originalWindow = globalThis.window;

let vite;
let AgentAssistant;
let i18n;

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

function getElementText(el) {
  const parts = [];
  const walk = (child) => {
    if (typeof child === 'string' || typeof child === 'number') {
      parts.push(String(child));
    } else if (Array.isArray(child)) {
      for (const c of child) {
        walk(c);
      }
    } else if (child && typeof child === 'object' && child.props && 'children' in child.props) {
      walk(child.props.children);
    }
  };
  walk(el?.props?.children);
  return parts.join(' ').trim();
}

function createHookHarness(i18nInstance) {
  const stateSlots = [];
  const refSlots = [];
  const effectRecords = [];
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
    useEffect(effectFn, deps) {
      const idx = effectIndex++;
      const prev = effectRecords[idx];
      const shouldRun =
        !prev ||
        !deps ||
        !prev.deps ||
        deps.length !== prev.deps.length ||
        deps.some((d, i) => !Object.is(d, prev.deps[i]));

      if (shouldRun) {
        prev?.cleanup?.();
        const cleanup = effectFn();
        effectRecords[idx] = {
          deps,
          cleanup: typeof cleanup === 'function' ? cleanup : () => {},
        };
      }
    },
    useTranslation() {
      return {
        t: i18nInstance.t.bind(i18nInstance),
        i18n: i18nInstance,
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
    globalThis.__nativeVoiceTestHarness = harness;
    latestTree = AgentAssistant(currentProps);
    return latestTree;
  }

  function unmount() {
    mounted = false;
    for (const rec of effectRecords) {
      rec?.cleanup?.();
    }
  }

  return { render, unmount };
}

function createMockSpeechSynthesis(initialVoices = []) {
  let voices = initialVoices;
  const listeners = new Map();
  const spokenUtterances = [];
  let cancelCalls = 0;

  class FakeUtterance {
    constructor(text) {
      this.text = text;
      this.lang = '';
      this.voice = null;
      this.onend = null;
      this.onerror = null;
    }
  }

  const synthesis = {
    getVoices() {
      return voices;
    },
    speak(utterance) {
      spokenUtterances.push(utterance);
    },
    cancel() {
      cancelCalls += 1;
    },
    addEventListener(type, fn, opts) {
      const list = listeners.get(type) || [];
      list.push({ fn, once: Boolean(opts?.once) });
      listeners.set(type, list);
    },
    removeEventListener(type, fn) {
      const list = listeners.get(type) || [];
      listeners.set(
        type,
        list.filter((entry) => entry.fn !== fn),
      );
    },
    dispatchVoicesChanged(nextVoices) {
      voices = nextVoices;
      const list = [...(listeners.get('voiceschanged') || [])];
      for (const entry of list) {
        if (entry.once) {
          synthesis.removeEventListener('voiceschanged', entry.fn);
        }
        entry.fn();
      }
    },
    setVoices(nextVoices) {
      voices = nextVoices;
    },
  };

  return {
    synthesis,
    Utterance: FakeUtterance,
    spokenUtterances,
    get cancelCalls() {
      return cancelCalls;
    },
  };
}

const nativeVoiceVitePlugin = {
  name: 'native-voice-test-hooks',
  enforce: 'pre',
  transform(code, id) {
    const normalizedId = id ? id.replace(/\\/g, '/') : '';
    if (normalizedId.endsWith('/src/components/AgentAssistant.jsx')) {
      return code
        .replace(
          /import\s+\{[^}]*\}\s+from\s+['"]react['"];/,
          [
            'const useEffect = (...args) => globalThis.__nativeVoiceTestHarness.useEffect(...args);',
            'const useRef = (...args) => globalThis.__nativeVoiceTestHarness.useRef(...args);',
            'const useState = (...args) => globalThis.__nativeVoiceTestHarness.useState(...args);',
          ].join('\n'),
        )
        .replace(
          /import\s+\{\s*useTranslation\s*\}\s+from\s+['"]react-i18next['"];/,
          'const useTranslation = (...args) => globalThis.__nativeVoiceTestHarness.useTranslation(...args);',
        );
    }
    if (normalizedId.endsWith('/src/services/supabaseClient.js')) {
      return [
        'export const BROWSER_AUTH_OPTIONS = Object.freeze({ auth: Object.freeze({}) });',
        'export function createBrowserAuthManager() { return { getAccessToken }; }',
        'export const supabase = null;',
        'export const isSupabaseAuthConfigured = true;',
        'export async function ensureAnonymousSession() { return { status: "authenticated", session: { access_token: "jwt-1" } }; }',
        'export async function getAccessToken() { return "jwt-1"; }',
        'export function subscribeToAuthChanges() { return () => {}; }',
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
    plugins: [nativeVoiceVitePlugin],
  });
  i18n = (await vite.ssrLoadModule('/src/i18n.js')).default;
  await i18n.changeLanguage('en');
  AgentAssistant = (await vite.ssrLoadModule('/src/components/AgentAssistant.jsx')).default;
});

beforeEach(async () => {
  await i18n.changeLanguage('en');
  globalThis.window = {
    setTimeout,
    clearTimeout,
    localStorage: {
      getItem: () => null,
      setItem: () => {},
    },
  };
});

afterEach(() => {
  globalThis.fetch = originalFetch;
  globalThis.window = originalWindow;
  delete globalThis.__nativeVoiceTestHarness;
});

after(async () => {
  await vite?.close();
});

describe('Voice selection & Markdown speech cleanup', () => {
  it('prefers en-IN, hi-IN, and te-IN (including te_IN), allows same primary language fallback, and never crosses languages', () => {
    const sampleVoices = [
      { name: 'David Desktop', lang: 'en-US', voiceURI: 'en-us-david', localService: true },
      { name: 'British Hazel', lang: 'en-GB', voiceURI: 'en-gb-hazel', localService: true },
      { name: 'Microsoft Ravi', lang: 'en-IN', voiceURI: 'en-in-ravi', localService: true },
      { name: 'Hindi US', lang: 'hi-US', voiceURI: 'hi-us', localService: true },
      { name: 'Google हिन्दी', lang: 'hi-IN', voiceURI: 'hi-in-google', localService: false },
      { name: 'Telugu Bare', lang: 'te', voiceURI: 'te-bare', localService: true },
      { name: 'Microsoft Shruti Online (Natural)', lang: 'te_IN', voiceURI: 'te-in-shruti', localService: false },
    ];

    // Exact Indian locale voices rank ahead of same-language regional/bare tags
    const enMatches = getMatchingNativeVoices(sampleVoices, 'en');
    assert.equal(enMatches[0]?.voiceURI, 'en-in-ravi');
    assert.equal(selectNativeVoice(sampleVoices, 'en')?.voiceURI, 'en-in-ravi');

    const hiMatches = getMatchingNativeVoices(sampleVoices, 'hi');
    assert.deepEqual(hiMatches.map((v) => v.voiceURI), ['hi-in-google', 'hi-us']);
    assert.equal(selectNativeVoice(sampleVoices, 'hi')?.voiceURI, 'hi-in-google');

    const teMatches = getMatchingNativeVoices(sampleVoices, 'te');
    assert.deepEqual(teMatches.map((v) => v.voiceURI), ['te-in-shruti', 'te-bare']);
    assert.equal(selectNativeVoice(sampleVoices, 'te')?.voiceURI, 'te-in-shruti');

    // Same primary language fallback works when exact Indian locale is unavailable
    const nonIndianVoices = [
      { name: 'Google US English', lang: 'en-US', voiceURI: 'en-us', default: true, localService: false },
      { name: 'Daniel', lang: 'en-GB', voiceURI: 'en-gb', localService: true },
      { name: 'Hindi US', lang: 'hi-US', voiceURI: 'hi-us', localService: true },
      { name: 'Telugu Bare', lang: 'te', voiceURI: 'te-bare', localService: true },
      { name: 'Google French', lang: 'fr-FR', voiceURI: 'fr-fr', localService: false },
    ];
    assert.equal(selectNativeVoice(nonIndianVoices, 'en')?.voiceURI, 'en-us');
    assert.equal(selectNativeVoice(nonIndianVoices, 'hi')?.voiceURI, 'hi-us');
    assert.equal(selectNativeVoice(nonIndianVoices, 'te')?.voiceURI, 'te-bare');

    // Never assign an English or Hindi voice to Telugu, and never assign an English voice to Hindi
    const onlyEnglishVoices = [
      { name: 'Google US English', lang: 'en-US', voiceURI: 'en-us', default: true, localService: false },
      { name: 'Microsoft Ravi', lang: 'en-IN', voiceURI: 'en-in-ravi', localService: true },
      { name: 'Google French', lang: 'fr-FR', voiceURI: 'fr-fr', localService: false },
    ];
    assert.equal(selectNativeVoice(onlyEnglishVoices, 'te'), null);
    assert.equal(selectNativeVoice(onlyEnglishVoices, 'hi'), null);

    const hindiAndEnglishVoices = [
      { name: 'Google US English', lang: 'en-US', voiceURI: 'en-us', default: true },
      { name: 'Google हिन्दी', lang: 'hi-IN', voiceURI: 'hi-in-google', localService: false },
    ];
    assert.equal(selectNativeVoice(hindiAndEnglishVoices, 'te'), null);
    assert.equal(selectNativeVoice([], 'te'), null);
  });

  it('handles empty initial getVoices() and resolves when voiceschanged fires', async () => {
    const mock = createMockSpeechSynthesis([]);
    const waitPromise = loadVoicesWithWait(mock.synthesis, { timeoutMs: 500 });

    setTimeout(() => {
      mock.synthesis.dispatchVoicesChanged([
        { name: 'Google తెలుగు', lang: 'te-IN', voiceURI: 'te-in-google' },
      ]);
    }, 10);

    const loaded = await waitPromise;
    assert.equal(loaded.length, 1);
    assert.equal(selectNativeVoice(loaded, 'te')?.voiceURI, 'te-in-google');
  });

  it('preserves full Telugu, Hindi, and English sample text through cleanup and chunking and resolves dominant script language', () => {
    const teSample = 'మీ మిరప పంట ఆకులను పరిశీలించండి. వాతావరణ పరిస్థితులను గమనించండి.';
    const hiSample = 'अपनी मिर्च की फसल की पत्तियों की जाँच करें। मौसम की स्थिति पर ध्यान दें।';
    const enSample = 'Check the chilli crop leaves and monitor the weather conditions.';

    assert.equal(stripMarkdownForSpeech(teSample), teSample);
    assert.equal(splitTextForSpeech(stripMarkdownForSpeech(teSample), 220).join(' '), teSample);

    assert.equal(stripMarkdownForSpeech(hiSample), hiSample);
    assert.equal(splitTextForSpeech(stripMarkdownForSpeech(hiSample), 220).join(' '), hiSample);

    assert.equal(stripMarkdownForSpeech(enSample), enSample);
    assert.equal(splitTextForSpeech(stripMarkdownForSpeech(enSample), 220).join(' '), enSample);

    assert.equal(resolveSpeechLanguage(teSample, 'en'), 'te');
    assert.equal(resolveSpeechLanguage(hiSample, 'en'), 'hi');
    assert.equal(resolveSpeechLanguage(enSample, 'en'), 'en');
    assert.equal(resolveSpeechLanguage('Check chilli (మిరప) crop leaves.', 'en'), 'en');

    const teMarkdown = [
      '### వరి నీటి యాజమాన్యం',
      '1. పొలంలో **2 నుండి 5 సెం.మీ.** నీరు మాత్రమే ఉంచండి',
      '- వివరాలు: [PJTAU సలహా](https://pjtau.edu.in/paddy) మరియు https://example.org చూడండి',
    ].join('\n');

    const tePlain = stripMarkdownForSpeech(teMarkdown);
    assert.equal(tePlain.includes('#'), false);
    assert.equal(tePlain.includes('**'), false);
    assert.equal(tePlain.includes('https://'), false);
    assert.match(tePlain, /వరి నీటి యాజమాన్యం\./);
    assert.match(tePlain, /1\. పొలంలో 2 నుండి 5 సెం\.మీ\. నీరు మాత్రమే ఉంచండి\./);
    assert.match(tePlain, /PJTAU సలహా/);

    const hiMarkdown = '## मिर्च की देखभाल\n- **थ्रिप्स** की जांच करें\n- अधिक जानकारी https://icar.org.in पर देखें';
    const hiPlain = stripMarkdownForSpeech(hiMarkdown);
    assert.equal(hiPlain.includes('#'), false);
    assert.equal(hiPlain.includes('**'), false);
    assert.equal(hiPlain.includes('https://'), false);
    assert.match(hiPlain, /मिर्च की देखभाल\./);
    assert.match(hiPlain, /थ्रिप्स की जांच करें/);
  });
});

describe('AgentAssistant multilingual voice output controls', () => {
  it('preserves complete Telugu/Hindi/English text, never assigns English or wrong-language voices, sets target locale, and cancels on stop/language change/unmount', async () => {
    const mockTts = createMockSpeechSynthesis([]);
    globalThis.window.speechSynthesis = mockTts.synthesis;
    globalThis.window.SpeechSynthesisUtterance = mockTts.Utterance;

    const teSample = 'మీ మిరప పంట ఆకులను పరిశీలించండి. వాతావరణ పరిస్థితులను గమనించండి.';
    const hiSample = 'अपनी मिर्च की फसल की पत्तियों की जाँच करें। मौसम की स्थिति पर ध्यान दें।';
    const enSample = 'Check the chilli crop leaves and monitor the weather conditions.';

    globalThis.fetch = async (_url, init) => {
      const reqBody = JSON.parse(init.body);
      const answerByLang = {
        en: enSample,
        hi: hiSample,
        te: teSample,
      };
      return new Response(
        JSON.stringify({
          status: 'ok',
          answer: answerByLang[reqBody.language] || answerByLang.en,
          language: reqBody.language,
          trace: { toolCalls: [] },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    };

    const harness = createHookHarness(i18n);
    const props = { authStatus: 'authenticated' };
    const getTree = () => harness.render(props);

    const submitQuestion = async (text) => {
      const textarea = findElements(getTree(), (el) => el.type === 'textarea')[0];
      textarea.props.onChange({ target: { value: text } });
      const form = findElements(getTree(), (el) => el.type === 'form')[0];
      await form.props.onSubmit({ preventDefault() {} });
    };

    // 1. Telugu with ONLY English & Hindi voices -> leaves utterance.voice unset (null), sets te-IN, sends full Telugu text
    await i18n.changeLanguage('te');
    mockTts.synthesis.setVoices([
      { name: 'Google US English', lang: 'en-US', voiceURI: 'en-us-only', default: true, localService: false },
      { name: 'Microsoft Ravi', lang: 'en-IN', voiceURI: 'en-in-only', localService: true },
      { name: 'Google हिन्दी', lang: 'hi-IN', voiceURI: 'hi-in-only', localService: false },
    ]);
    await submitQuestion('గుంటూరు మిరప సూచన');

    const listenBtnTe = findElements(
      getTree(),
      (el) => el.type === 'button' && getElementText(el).includes(i18n.t('listenAdvice')),
    )[0];
    assert.ok(listenBtnTe);
    await listenBtnTe.props.onClick();

    assert.equal(mockTts.spokenUtterances.length, 1);
    assert.equal(mockTts.spokenUtterances[0].lang, 'te-IN');
    assert.equal(mockTts.spokenUtterances[0].voice, null);
    assert.equal(mockTts.spokenUtterances[0].text, teSample);
    const statusNotesTe = findElements(
      getTree(),
      (el) => el.props?.className === 'voice-output-note',
    );
    assert.equal(statusNotesTe.length, 0);

    // Stop playback before testing native te-IN voice selection
    const stopBtnFallback = findElements(
      getTree(),
      (el) => el.type === 'button' && getElementText(el).includes(i18n.t('stopSpeaking')),
    )[0];
    assert.ok(stopBtnFallback);
    stopBtnFallback.props.onClick();

    // 2. Populate native te-IN voice via voiceschanged -> Telugu prefers te-IN native voice
    mockTts.synthesis.dispatchVoicesChanged([
      { name: 'English India', lang: 'en-IN', voiceURI: 'en-in-only' },
      { name: 'Microsoft Shruti Online (Natural)', lang: 'te-IN', voiceURI: 'te-in-shruti' },
      { name: 'Google हिन्दी', lang: 'hi-IN', voiceURI: 'hi-in-google' },
    ]);

    const listenBtnTe2 = findElements(
      getTree(),
      (el) => el.type === 'button' && getElementText(el).includes(i18n.t('listenAdvice')),
    )[0];
    await listenBtnTe2.props.onClick();

    assert.equal(mockTts.spokenUtterances.length, 2);
    assert.equal(mockTts.spokenUtterances[1].lang, 'te-IN');
    assert.equal(mockTts.spokenUtterances[1].voice.voiceURI, 'te-in-shruti');
    assert.equal(mockTts.spokenUtterances[1].text, teSample);

    // Explicit stop button cancels speech
    const stopBtn = findElements(
      getTree(),
      (el) => el.type === 'button' && getElementText(el).includes(i18n.t('stopSpeaking')),
    )[0];
    assert.ok(stopBtn);
    const cancelsBeforeStop = mockTts.cancelCalls;
    stopBtn.props.onClick();
    assert.ok(mockTts.cancelCalls > cancelsBeforeStop);

    // 3a. Hindi with ONLY English voices -> leaves utterance.voice unset, sets hi-IN, sends full Hindi text
    await i18n.changeLanguage('hi');
    mockTts.synthesis.setVoices([
      { name: 'English India', lang: 'en-IN', voiceURI: 'en-in-only' },
      { name: 'Google US English', lang: 'en-US', voiceURI: 'en-us-only', default: true },
    ]);
    await submitQuestion('वारंगल मिर्च की फसल');
    const listenBtnHiFallback = findElements(
      getTree(),
      (el) => el.type === 'button' && getElementText(el).includes(i18n.t('listenAdvice')),
    )[0];
    await listenBtnHiFallback.props.onClick();

    const hiFallbackUtterance = mockTts.spokenUtterances[mockTts.spokenUtterances.length - 1];
    assert.equal(hiFallbackUtterance.lang, 'hi-IN');
    assert.equal(hiFallbackUtterance.voice, null);
    assert.equal(hiFallbackUtterance.text, hiSample);

    // 3b. Hindi with hi-IN available selects hi-IN, and switching language cancels speech immediately
    const stopBtnHi = findElements(
      getTree(),
      (el) => el.type === 'button' && getElementText(el).includes(i18n.t('stopSpeaking')),
    )[0];
    stopBtnHi.props.onClick();
    mockTts.synthesis.setVoices([
      { name: 'English India', lang: 'en-IN', voiceURI: 'en-in-only' },
      { name: 'Google हिन्दी', lang: 'hi-IN', voiceURI: 'hi-in-google' },
    ]);
    const listenBtnHi = findElements(
      getTree(),
      (el) => el.type === 'button' && getElementText(el).includes(i18n.t('listenAdvice')),
    )[0];
    await listenBtnHi.props.onClick();

    const lastHiUtterance = mockTts.spokenUtterances[mockTts.spokenUtterances.length - 1];
    assert.equal(lastHiUtterance.lang, 'hi-IN');
    assert.equal(lastHiUtterance.voice.voiceURI, 'hi-in-google');
    assert.equal(lastHiUtterance.text, hiSample);

    const cancelsBeforeLangChange = mockTts.cancelCalls;
    await i18n.changeLanguage('en');
    assert.ok(mockTts.cancelCalls > cancelsBeforeLangChange);

    // 4. English selects en-IN and sends full English text, and unmount cancels active playback
    await submitQuestion('Guntur drainage check');
    const listenBtnEn = findElements(
      getTree(),
      (el) => el.type === 'button' && getElementText(el).includes(i18n.t('listenAdvice')),
    )[0];
    await listenBtnEn.props.onClick();
    const lastEnUtterance = mockTts.spokenUtterances[mockTts.spokenUtterances.length - 1];
    assert.equal(lastEnUtterance.lang, 'en-IN');
    assert.equal(lastEnUtterance.voice.voiceURI, 'en-in-only');
    assert.equal(lastEnUtterance.text, enSample);

    // 5. Even if getVoices() returns empty after wait, playback proceeds using browser default voice & target lang
    const stopBtnEn = findElements(
      getTree(),
      (el) => el.type === 'button' && getElementText(el).includes(i18n.t('stopSpeaking')),
    )[0];
    stopBtnEn.props.onClick();

    mockTts.synthesis.setVoices([]);
    const origSetTimeout = globalThis.window.setTimeout;
    globalThis.window.setTimeout = (fn) => origSetTimeout(fn, 1);
    try {
      const listenBtnEmpty = findElements(
        getTree(),
        (el) => el.type === 'button' && getElementText(el).includes(i18n.t('listenAdvice')),
      )[0];
      await listenBtnEmpty.props.onClick();
    } finally {
      globalThis.window.setTimeout = origSetTimeout;
    }
    const lastEmptyVoiceUtterance = mockTts.spokenUtterances[mockTts.spokenUtterances.length - 1];
    assert.equal(lastEmptyVoiceUtterance.lang, 'en-IN');
    assert.equal(lastEmptyVoiceUtterance.voice, null);

    const cancelsBeforeUnmount = mockTts.cancelCalls;
    harness.unmount();
    assert.ok(mockTts.cancelCalls > cancelsBeforeUnmount);
  });
});
