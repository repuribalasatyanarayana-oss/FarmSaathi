import assert from 'node:assert/strict';
import { after, afterEach, before, describe, it } from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import {
  getAgentRequestTimeoutMs,
  IMAGE_REQUEST_TIMEOUT_MS,
  queryFarmingAgent,
  TEXT_REQUEST_TIMEOUT_MS,
} from '../src/services/agentApi.js';
import {
  calculateScaledDimensions,
  formatFileSizeKb,
  MAX_COMPRESSED_IMAGE_BYTES,
  MAX_IMAGE_BASE64_LENGTH,
  MAX_IMAGE_DIMENSION,
  MAX_INPUT_IMAGE_BYTES,
  validateImageFile,
} from '../src/utils/imageUtils.js';
import {
  getSpeechLocale,
  getSpeechRecognitionConstructor,
  getSpeechSynthesisApi,
  mergeSpeechTranscript,
  splitTextForSpeech,
  stripMarkdownForSpeech,
} from '../src/utils/speechUtils.js';

const originalFetch = globalThis.fetch;

let vite;
let i18n;
let AgentAssistant;

before(async () => {
  vite = await createServer({
    server: { middlewareMode: true },
    appType: 'custom',
    logLevel: 'silent',
  });
  i18n = (await vite.ssrLoadModule('/src/i18n.js')).default;
  AgentAssistant = (await vite.ssrLoadModule('/src/components/AgentAssistant.jsx')).default;
});

afterEach(() => {
  globalThis.fetch = originalFetch;
});

after(async () => {
  await vite?.close();
});

describe('Multimodal image validation & scaling utilities', () => {
  it('accepts JPEG, PNG, WebP files and rejects unsupported or oversized files', () => {
    assert.equal(validateImageFile({ type: 'image/jpeg', size: 2048, name: 'leaf.jpg' }), 'image/jpeg');
    assert.equal(validateImageFile({ type: 'image/png', size: 4096, name: 'leaf.png' }), 'image/png');
    assert.equal(validateImageFile({ type: 'image/webp', size: 4096, name: 'leaf.webp' }), 'image/webp');
    assert.equal(validateImageFile({ type: '', size: 4096, name: 'leaf.jpeg' }), 'image/jpeg');

    assert.throws(
      () => validateImageFile({ type: 'image/gif', size: 1024, name: 'anim.gif' }),
      (err) => err.code === 'UNSUPPORTED_IMAGE_TYPE',
    );
    assert.throws(
      () => validateImageFile({ type: 'image/jpeg', size: 0, name: 'empty.jpg' }),
      (err) => err.code === 'INVALID_IMAGE',
    );
    assert.throws(
      () =>
        validateImageFile({
          type: 'image/jpeg',
          size: MAX_INPUT_IMAGE_BYTES + 1,
          name: 'huge.jpg',
        }),
      (err) => err.code === 'IMAGE_TOO_LARGE',
    );
  });

  it('scales dimensions to max 1024px preserving aspect ratio and enforces 300 KB / 440k base64 caps', () => {
    assert.equal(MAX_IMAGE_DIMENSION, 1024);
    assert.equal(MAX_COMPRESSED_IMAGE_BYTES, 300 * 1024);
    assert.equal(MAX_IMAGE_BASE64_LENGTH, 440_000);
    assert.deepEqual(calculateScaledDimensions(800, 600), { width: 800, height: 600 });
    assert.deepEqual(calculateScaledDimensions(2048, 1024), {
      width: MAX_IMAGE_DIMENSION,
      height: 512,
    });
    assert.deepEqual(calculateScaledDimensions(1000, 2000), {
      width: 512,
      height: MAX_IMAGE_DIMENSION,
    });
    assert.equal(formatFileSizeKb(MAX_COMPRESSED_IMAGE_BYTES), '300 KB');
  });
});

describe('Speech input & output utilities', () => {
  it('maps English, Hindi, and Telugu locales and detects browser APIs safely', () => {
    assert.equal(getSpeechLocale('en'), 'en-IN');
    assert.equal(getSpeechLocale('hi'), 'hi-IN');
    assert.equal(getSpeechLocale('te'), 'te-IN');
    assert.equal(getSpeechLocale('te-IN'), 'te-IN');

    assert.equal(getSpeechRecognitionConstructor(null), null);
    const fakeRec = function FakeRec() {};
    assert.equal(getSpeechRecognitionConstructor({ webkitSpeechRecognition: fakeRec }), fakeRec);

    assert.equal(getSpeechSynthesisApi(null), null);
    const fakeSynth = { cancel() {}, speak() {} };
    const fakeUtt = function FakeUtt() {};
    const api = getSpeechSynthesisApi({
      speechSynthesis: fakeSynth,
      SpeechSynthesisUtterance: fakeUtt,
    });
    assert.equal(api.synthesis, fakeSynth);
    assert.equal(api.Utterance, fakeUtt);
  });

  it('merges recognized speech transcripts, strips Markdown, and chunks long text safely', () => {
    assert.equal(mergeSpeechTranscript('', 'chilli leaf curl'), 'chilli leaf curl');
    assert.equal(mergeSpeechTranscript('In Guntur', 'leaves are curling'), 'In Guntur leaves are curling');

    const cleaned = stripMarkdownForSpeech(
      '### Advisory\n- Inspect **thrips** per [ICAR](https://icar.org.in) guidance.\nSee https://example.com',
    );
    assert.equal(cleaned.includes('#'), false);
    assert.equal(cleaned.includes('**'), false);
    assert.equal(cleaned.includes('https://'), false);
    assert.match(cleaned, /Inspect thrips per ICAR guidance/);

    const chunks = splitTextForSpeech(
      'First sentence about paddy irrigation. Second sentence about stem borer IPM. Third sentence recommending KVK visit.',
      55,
    );
    assert.ok(chunks.length >= 2);
    for (const chunk of chunks) {
      assert.ok(chunk.length <= 55);
    }
  });
});

describe('Multimodal agentApi & EN/HI/TE UI rendering', () => {
  it('includes image payload when provided and omits it for text-only requests', async () => {
    const bodies = [];
    globalThis.fetch = async (_url, init) => {
      bodies.push(JSON.parse(init.body));
      return new Response(
        JSON.stringify({ status: 'ok', answer: 'Ok', language: 'en', trace: {} }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    };

    await queryFarmingAgent({
      question: 'Check paddy water management',
      language: 'en',
      tokenProvider: async () => 'jwt-1',
    });
    assert.equal('image' in bodies[0], false);

    await queryFarmingAgent({
      question: 'What is on this leaf?',
      language: 'te',
      location: 'Guntur',
      image: { mimeType: 'image/jpeg', data: 'dGVzdA==' },
      tokenProvider: async () => 'jwt-1',
    });
    assert.deepEqual(bodies[1].image, { mimeType: 'image/jpeg', data: 'dGVzdA==' });
  });

  it('uses 45s timeout for text requests and 70s (> 60s backend) timeout for image requests, and cleans up aborted image requests', async () => {
    assert.equal(TEXT_REQUEST_TIMEOUT_MS, 45_000);
    assert.equal(IMAGE_REQUEST_TIMEOUT_MS, 70_000);
    assert.ok(IMAGE_REQUEST_TIMEOUT_MS > 60_000);
    assert.equal(getAgentRequestTimeoutMs(false), 45_000);
    assert.equal(getAgentRequestTimeoutMs(true), 70_000);

    let fetchCalls = 0;
    globalThis.fetch = () => {
      fetchCalls += 1;
      return new Response('{}', { status: 200 });
    };

    const controller = new AbortController();
    controller.abort();

    await assert.rejects(
      () =>
        queryFarmingAgent({
          question: 'Analyze image',
          language: 'en',
          image: { mimeType: 'image/jpeg', data: 'dGVzdA==' },
          signal: controller.signal,
          tokenProvider: async () => 'jwt-1',
        }),
      (err) => err?.name === 'AbortError',
    );
    assert.equal(fetchCalls, 0);
  });

  it('renders multimodal photo and voice controls across EN, HI, and TE without SSR errors', async () => {
    const keys = [
      'cropPhotoLabel',
      'choosePhoto',
      'takePhoto',
      'replacePhoto',
      'removePhoto',
      'imageUnsupportedError',
      'imageTooLargeError',
      'defaultImageQuestion',
      'voiceInputStart',
      'voiceInputStop',
      'voiceListening',
      'listenAdvice',
      'stopSpeaking',
    ];

    for (const lng of ['en', 'hi', 'te']) {
      await i18n.changeLanguage(lng);
      for (const key of keys) {
        const val = i18n.t(key);
        assert.ok(typeof val === 'string' && val.trim().length > 0, `Missing ${lng}.${key}`);
      }
      const html = renderToStaticMarkup(
        React.createElement(AgentAssistant, { authStatus: 'authenticated' }),
      );
      assert.ok(html.includes(i18n.t('choosePhoto')));
      assert.ok(html.includes(i18n.t('takePhoto')));
      assert.ok(html.includes(i18n.t('voiceInputStart')));
    }
  });
});
