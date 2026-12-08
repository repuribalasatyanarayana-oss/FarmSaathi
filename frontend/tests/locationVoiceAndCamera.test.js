import assert from 'node:assert/strict';
import { after, afterEach, before, beforeEach, describe, it } from 'node:test';
import { createServer } from 'vite';
import {
  captureVideoFrameAsFile,
  classifyCameraError,
  requestRearCameraStream,
  stopMediaStream,
} from '../src/utils/cameraUtils.js';
import {
  cleanLocationTranscript,
  hasNonLatinScript,
} from '../src/utils/speechUtils.js';

const originalWindow = globalThis.window;
const originalDocument = globalThis.document;
const originalNavigator = globalThis.navigator;
const originalImage = globalThis.Image;
const originalFileReader = globalThis.FileReader;
const originalUrlCreate = globalThis.URL?.createObjectURL;
const originalUrlRevoke = globalThis.URL?.revokeObjectURL;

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

function getButtonText(buttonEl) {
  const textPieces = [];
  const walk = (child) => {
    if (typeof child === 'string' || typeof child === 'number') {
      textPieces.push(String(child));
    } else if (Array.isArray(child)) {
      for (const c of child) {
        walk(c);
      }
    } else if (child && typeof child === 'object' && child.props && 'children' in child.props) {
      walk(child.props.children);
    }
  };
  walk(buttonEl?.props?.children);
  return textPieces.join(' ').trim();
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

  const mockFileInput = {
    clickCalls: 0,
    click() {
      this.clickCalls += 1;
    },
  };

  const mockVideoEl = {
    videoWidth: 1280,
    videoHeight: 720,
    srcObject: null,
    playCalls: 0,
    play() {
      this.playCalls += 1;
      return Promise.resolve();
    },
  };

  function syncRefs(tree) {
    const fileInputs = findElements(
      tree,
      (el) => el.type === 'input' && el.props?.type === 'file',
    );
    for (const el of fileInputs) {
      const refObj = el.props?.ref || el.ref;
      if (refObj && typeof refObj === 'object') {
        refObj.current = mockFileInput;
      }
    }

    const videos = findElements(tree, (el) => el.type === 'video');
    if (videos[0]) {
      const refObj = videos[0].props?.ref || videos[0].ref;
      if (refObj && typeof refObj === 'object') {
        refObj.current = mockVideoEl;
      }
    }
  }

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
    globalThis.__locationCameraTestHarness = harness;
    latestTree = AgentAssistant(currentProps);
    syncRefs(latestTree);
    // Re-run effects once refs are attached when cameraStream updates
    stateIndex = 0;
    refIndex = 0;
    effectIndex = 0;
    latestTree = AgentAssistant(currentProps);
    syncRefs(latestTree);
    return latestTree;
  }

  function unmount() {
    mounted = false;
    for (const rec of effectRecords) {
      rec?.cleanup?.();
    }
  }

  return { render, unmount, mockFileInput, mockVideoEl };
}

function mountAssistant(props = { authStatus: 'authenticated' }) {
  const harness = createHookHarness(i18n);
  harness.render(props);

  const findButtonByLabel = (label) => {
    const tree = harness.render(props);
    return findElements(
      tree,
      (el) => el.type === 'button' && getButtonText(el).includes(label),
    )[0];
  };

  const getLocationInput = () => {
    const tree = harness.render(props);
    return findElements(
      tree,
      (el) => el.type === 'input' && el.props?.id === 'farming-location-input',
    )[0];
  };

  const getVideoElement = () => {
    const tree = harness.render(props);
    return findElements(tree, (el) => el.type === 'video')[0];
  };

  const getPreviewImage = () => {
    const tree = harness.render(props);
    return findElements(tree, (el) => el.type === 'img')[0];
  };

  const getStatusAndAlertMessages = () => {
    const tree = harness.render(props);
    return findElements(
      tree,
      (el) => el.props?.role === 'status' || el.props?.role === 'alert',
    ).map((el) => getButtonText(el));
  };

  return {
    ...harness,
    findButtonByLabel,
    getLocationInput,
    getVideoElement,
    getPreviewImage,
    getStatusAndAlertMessages,
  };
}

function createFakeCanvasDocument({ blobBytes = 1024 } = {}) {
  let drewVideo = false;
  let lastWidth = 0;
  let lastHeight = 0;

  return {
    get drewVideo() {
      return drewVideo;
    },
    get lastWidth() {
      return lastWidth;
    },
    get lastHeight() {
      return lastHeight;
    },
    createElement(tag) {
      if (tag !== 'canvas') {
        return {};
      }
      return {
        width: 0,
        height: 0,
        getContext() {
          return {
            fillStyle: '',
            fillRect() {},
            drawImage(_src, _x, _y, w, h) {
              drewVideo = true;
              lastWidth = w;
              lastHeight = h;
            },
          };
        },
        toBlob(cb, mimeType) {
          cb(new Blob([new Uint8Array(blobBytes)], { type: mimeType || 'image/jpeg' }));
        },
      };
    },
  };
}

function installBrowserCompressionStubs(fakeDoc) {
  let nextPreviewId = 1;
  const revokedUrls = [];

  globalThis.document = fakeDoc;
  globalThis.URL.createObjectURL = () => `blob:crop-preview-${nextPreviewId++}`;
  globalThis.URL.revokeObjectURL = (url) => {
    revokedUrls.push(url);
  };

  globalThis.Image = class FakeImage {
    constructor() {
      this.naturalWidth = 1280;
      this.naturalHeight = 720;
      this.onload = null;
      this.onerror = null;
    }

    set src(_val) {
      queueMicrotask(() => {
        this.onload?.();
      });
    }
  };

  globalThis.FileReader = class FakeFileReader {
    constructor() {
      this.result = null;
      this.onload = null;
      this.onerror = null;
    }

    readAsDataURL() {
      queueMicrotask(() => {
        this.result = 'data:image/jpeg;base64,ZmFrZWNhbWVyYWNhcHR1cmU=';
        this.onload?.();
      });
    }
  };

  return { revokedUrls };
}

const lifecycleTestVitePlugin = {
  name: 'location-camera-test-hooks',
  enforce: 'pre',
  transform(code, id) {
    const normalizedId = id ? id.replace(/\\/g, '/') : '';
    if (normalizedId.endsWith('/src/components/AgentAssistant.jsx')) {
      return code
        .replace(
          /import\s+\{[^}]*\}\s+from\s+['"]react['"];/,
          [
            'const useEffect = (...args) => globalThis.__locationCameraTestHarness.useEffect(...args);',
            'const useRef = (...args) => globalThis.__locationCameraTestHarness.useRef(...args);',
            'const useState = (...args) => globalThis.__locationCameraTestHarness.useState(...args);',
          ].join('\n'),
        )
        .replace(
          /import\s+\{\s*useTranslation\s*\}\s+from\s+['"]react-i18next['"];/,
          'const useTranslation = (...args) => globalThis.__locationCameraTestHarness.useTranslation(...args);',
        );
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
  globalThis.window = originalWindow;
  globalThis.document = originalDocument;
  Object.defineProperty(globalThis, 'navigator', {
    value: originalNavigator,
    configurable: true,
    writable: true,
  });
  globalThis.Image = originalImage;
  globalThis.FileReader = originalFileReader;
  if (globalThis.URL) {
    globalThis.URL.createObjectURL = originalUrlCreate;
    globalThis.URL.revokeObjectURL = originalUrlRevoke;
  }
  delete globalThis.__locationCameraTestHarness;
});

after(async () => {
  await vite?.close();
});

describe('Location speech & camera utilities', () => {
  it('cleans spoken location punctuation without altering regional text and detects Indic script', () => {
    assert.equal(cleanLocationTranscript('Guntur, Andhra Pradesh.'), 'Guntur, Andhra Pradesh');
    assert.equal(cleanLocationTranscript('वारंगल। '), 'वारंगल');
    assert.equal(cleanLocationTranscript('గుంటూరు.'), 'గుంటూరు');
    assert.equal(hasNonLatinScript('గుంటూరు'), true);
    assert.equal(hasNonLatinScript('वारंगल'), true);
    assert.equal(hasNonLatinScript('Guntur, Andhra Pradesh'), false);
  });

  it('requests rear-facing camera, classifies errors, converts video frame to File, and stops tracks', async () => {
    let capturedConstraints = null;
    let stoppedCount = 0;
    const fakeStream = {
      getTracks() {
        return [
          {
            stop() {
              stoppedCount += 1;
            },
          },
          {
            stop() {
              stoppedCount += 1;
            },
          },
        ];
      },
    };

    const stream = await requestRearCameraStream({
      async getUserMedia(constraints) {
        capturedConstraints = constraints;
        return fakeStream;
      },
    });
    assert.deepEqual(capturedConstraints, {
      video: { facingMode: { ideal: 'environment' } },
      audio: false,
    });
    assert.equal(stream, fakeStream);

    stopMediaStream(stream);
    assert.equal(stoppedCount, 2);

    assert.equal(classifyCameraError({ name: 'NotAllowedError' }), 'CAMERA_PERMISSION_DENIED');
    assert.equal(classifyCameraError({ name: 'NotFoundError' }), 'CAMERA_UNAVAILABLE');

    const fakeDoc = createFakeCanvasDocument({ blobBytes: 2048 });
    const file = await captureVideoFrameAsFile(
      { videoWidth: 1024, videoHeight: 768 },
      { doc: fakeDoc },
    );
    assert.ok(file instanceof File);
    assert.equal(file.type, 'image/jpeg');
    assert.equal(file.size, 2048);
    assert.equal(fakeDoc.drewVideo, true);
    assert.equal(fakeDoc.lastWidth, 1024);
    assert.equal(fakeDoc.lastHeight, 768);
  });
});

describe('AgentAssistant voice location input', () => {
  it('recognizes spoken locations in en-IN, hi-IN, and te-IN and keeps location editable', async () => {
    const recognitionInstances = [];

    class FakeSpeechRecognition {
      constructor() {
        this.lang = '';
        this.interimResults = false;
        this.continuous = true;
        this.started = false;
        this.stopped = false;
        this.onresult = null;
        this.onerror = null;
        this.onend = null;
        recognitionInstances.push(this);
      }

      start() {
        this.started = true;
      }

      stop() {
        this.stopped = true;
        this.onend?.();
      }

      abort() {
        this.stopped = true;
      }
    }

    globalThis.window.SpeechRecognition = FakeSpeechRecognition;

    const ui = mountAssistant();

    const cases = [
      { lng: 'en', expectedLocale: 'en-IN', spoken: 'Guntur, Andhra Pradesh.' },
      { lng: 'hi', expectedLocale: 'hi-IN', spoken: 'वारंगल।' },
      { lng: 'te', expectedLocale: 'te-IN', spoken: 'గుంటూరు.' },
    ];

    for (const testCase of cases) {
      await i18n.changeLanguage(testCase.lng);
      const speakBtn = ui.findButtonByLabel(i18n.t('locationVoiceStart'));
      assert.ok(speakBtn, `Expected location voice button in ${testCase.lng}`);

      speakBtn.props.onClick();
      const rec = recognitionInstances[recognitionInstances.length - 1];
      assert.equal(rec.started, true);
      assert.equal(rec.lang, testCase.expectedLocale);

      // Simulate interim then final speech recognition result
      rec.onresult({
        resultIndex: 0,
        results: [{ 0: { transcript: testCase.spoken }, isFinal: true }],
      });
      rec.onend();

      const expectedClean = cleanLocationTranscript(testCase.spoken);
      assert.equal(ui.getLocationInput().props.value, expectedClean);

      // Farmer can edit recognized text manually
      ui.getLocationInput().props.onChange({ target: { value: `${expectedClean}, India` } });
      assert.equal(ui.getLocationInput().props.value, `${expectedClean}, India`);
    }

    ui.unmount();
  });

  it('cancels location listening cleanly and prevents simultaneous location and question mic sessions', () => {
    const instances = [];

    class FakeSpeechRecognition {
      constructor() {
        this.lang = '';
        this.onend = null;
        this.stopped = false;
        instances.push(this);
      }

      start() {}

      stop() {
        this.stopped = true;
        this.onend?.();
      }

      abort() {
        this.stopped = true;
      }
    }

    globalThis.window.webkitSpeechRecognition = FakeSpeechRecognition;

    const ui = mountAssistant();
    ui.findButtonByLabel(i18n.t('locationVoiceStart')).props.onClick();
    assert.equal(instances.length, 1);
    assert.ok(
      ui.getStatusAndAlertMessages().some((msg) => msg.includes(i18n.t('locationListening'))),
    );

    // Clicking Stop listening cancels active location session
    ui.findButtonByLabel(i18n.t('voiceInputStop')).props.onClick();
    assert.equal(instances[0].stopped, true);

    // Starting question mic while location mic is active stops location mic first
    ui.findButtonByLabel(i18n.t('locationVoiceStart')).props.onClick();
    assert.equal(instances.length, 2);
    ui.findButtonByLabel(i18n.t('voiceInputStart')).props.onClick();
    assert.equal(instances[1].stopped, true);
    assert.equal(instances.length, 3);
    assert.equal(instances[2].stopped, false);

    ui.unmount();
    assert.equal(instances[2].stopped, true);
  });

  it('handles unsupported speech recognition cleanly without crashing', () => {
    delete globalThis.window.SpeechRecognition;
    delete globalThis.window.webkitSpeechRecognition;

    const ui = mountAssistant();
    ui.findButtonByLabel(i18n.t('locationVoiceStart')).props.onClick();

    assert.ok(
      ui.getStatusAndAlertMessages().some((msg) => msg.includes(i18n.t('voiceInputUnsupported'))),
    );
    ui.unmount();
  });
});

describe('AgentAssistant direct camera capture & gallery separation', () => {
  it('opens rear camera on Take photo, captures frame through compression pipeline, stops tracks, and keeps Choose photo for gallery', async () => {
    const fakeDoc = createFakeCanvasDocument({ blobBytes: 4096 });
    installBrowserCompressionStubs(fakeDoc);

    let trackStops = 0;
    let getUserMediaArgs = null;
    const fakeStream = {
      getTracks: () => [{ stop: () => { trackStops += 1; } }],
    };

    Object.defineProperty(globalThis, 'navigator', {
      value: {
        mediaDevices: {
          async getUserMedia(constraints) {
            getUserMediaArgs = constraints;
            return fakeStream;
          },
        },
      },
      configurable: true,
      writable: true,
    });

    const ui = mountAssistant();

    // Choose photo still invokes the gallery file input
    ui.findButtonByLabel(i18n.t('choosePhoto')).props.onClick();
    assert.equal(ui.mockFileInput.clickCalls, 1);

    // Take photo invokes getUserMedia, NOT the gallery file input
    await ui.findButtonByLabel(i18n.t('takePhoto')).props.onClick();
    assert.equal(ui.mockFileInput.clickCalls, 1);
    assert.deepEqual(getUserMediaArgs, {
      video: { facingMode: { ideal: 'environment' } },
      audio: false,
    });

    const videoEl = ui.getVideoElement();
    assert.ok(videoEl);
    assert.equal(videoEl.props.playsInline, true);
    assert.equal(videoEl.props.muted, true);

    // Capture photo converts video frame into File, compresses it, shows preview, and stops tracks
    await ui.findButtonByLabel(i18n.t('capturePhoto')).props.onClick();
    assert.equal(trackStops, 1);
    assert.equal(fakeDoc.drewVideo, true);
    assert.equal(ui.getVideoElement(), undefined);
    assert.ok(ui.getPreviewImage());
    assert.ok(ui.getPreviewImage().props.src.startsWith('blob:crop-preview-'));

    ui.unmount();
  });

  it('stops camera tracks when cancelled and on unmount', async () => {
    let trackStops = 0;
    const fakeStream = {
      getTracks: () => [
        { stop: () => { trackStops += 1; } },
        { stop: () => { trackStops += 1; } },
      ],
    };

    Object.defineProperty(globalThis, 'navigator', {
      value: {
        mediaDevices: {
          async getUserMedia() {
            return fakeStream;
          },
        },
      },
      configurable: true,
      writable: true,
    });

    const ui = mountAssistant();

    // Cancel camera stops all tracks and closes video preview
    await ui.findButtonByLabel(i18n.t('takePhoto')).props.onClick();
    assert.ok(ui.getVideoElement());
    ui.findButtonByLabel(i18n.t('cancelCamera')).props.onClick();
    assert.equal(trackStops, 2);
    assert.equal(ui.getVideoElement(), undefined);

    // Opening camera then unmounting stops all tracks
    await ui.findButtonByLabel(i18n.t('takePhoto')).props.onClick();
    assert.ok(ui.getVideoElement());
    ui.unmount();
    assert.equal(trackStops, 4);
  });

  it('shows friendly translated errors on permission denial or missing camera hardware without opening gallery', async () => {
    Object.defineProperty(globalThis, 'navigator', {
      value: {
        mediaDevices: {
          async getUserMedia() {
            const err = new Error('User denied camera');
            err.name = 'NotAllowedError';
            throw err;
          },
        },
      },
      configurable: true,
      writable: true,
    });

    const ui = mountAssistant();
    await ui.findButtonByLabel(i18n.t('takePhoto')).props.onClick();
    assert.equal(ui.mockFileInput.clickCalls, 0);
    assert.ok(
      ui
        .getStatusAndAlertMessages()
        .some((msg) => msg.includes(i18n.t('cameraPermissionDeniedError'))),
    );

    // Missing camera hardware
    Object.defineProperty(globalThis, 'navigator', {
      value: {
        mediaDevices: {
          async getUserMedia() {
            const err = new Error('Requested device not found');
            err.name = 'NotFoundError';
            throw err;
          },
        },
      },
      configurable: true,
      writable: true,
    });

    await ui.findButtonByLabel(i18n.t('takePhoto')).props.onClick();
    assert.equal(ui.mockFileInput.clickCalls, 0);
    assert.ok(
      ui.getStatusAndAlertMessages().some((msg) => msg.includes(i18n.t('cameraUnavailableError'))),
    );

    // Completely unavailable mediaDevices
    Object.defineProperty(globalThis, 'navigator', {
      value: {},
      configurable: true,
      writable: true,
    });

    await ui.findButtonByLabel(i18n.t('takePhoto')).props.onClick();
    assert.equal(ui.mockFileInput.clickCalls, 0);

    ui.unmount();
  });

  it('verifies new EN, HI, and TE translation keys for location voice and direct camera capture', async () => {
    const newKeys = [
      'locationVoiceStart',
      'locationListening',
      'locationVoiceError',
      'locationNonLatinHint',
      'locationNotResolvedNotice',
      'capturePhoto',
      'cancelCamera',
      'cameraPermissionDeniedError',
      'cameraUnavailableError',
      'photoCapturedSuccess',
    ];

    for (const lng of ['en', 'hi', 'te']) {
      await i18n.changeLanguage(lng);
      for (const key of newKeys) {
        const val = i18n.t(key);
        assert.ok(typeof val === 'string' && val.trim().length > 0, `Missing ${lng}.${key}`);
        if (lng !== 'en') {
          assert.notEqual(val, i18n.getFixedT('en')(key), `Untranslated ${lng}.${key}`);
        }
      }
    }
  });
});
