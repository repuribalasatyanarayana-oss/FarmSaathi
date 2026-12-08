const SPEECH_LOCALE_MAP = Object.freeze({
  en: 'en-IN',
  hi: 'hi-IN',
  te: 'te-IN',
});

const PREFERRED_VOICE_PATTERNS = Object.freeze([
  { pattern: /\b(natural|neural|online|wavenet)\b/i, score: 35 },
  { pattern: /\bgoogle\b/i, score: 25 },
  { pattern: /\bmicrosoft\b/i, score: 20 },
  {
    pattern:
      /\b(raveena|aditi|kajal|prabhat|neerja|shruti|mohan|hemant|kalpana|swara|madhur|valluvar|chitra|heera|ravi)\b|\(india\)/i,
    score: 18,
  },
]);

export function normalizeLocaleTag(locale) {
  return String(locale || '')
    .trim()
    .replace(/_/g, '-')
    .toLowerCase();
}

export function resolveSpeechLanguage(text, preferredLanguage = 'en') {
  const base = normalizeLocaleTag(preferredLanguage).split('-')[0] || 'en';
  if (base === 'te' || base === 'hi') {
    return base;
  }

  const str = String(text || '');
  const teCount = str.match(/\p{Script=Telugu}/gu)?.length || 0;
  const hiCount = str.match(/\p{Script=Devanagari}/gu)?.length || 0;
  if (teCount === 0 && hiCount === 0) {
    return base;
  }

  const latinCount = str.match(/\p{Script=Latin}/gu)?.length || 0;
  if (teCount >= hiCount && teCount > latinCount) {
    return 'te';
  }
  if (hiCount > teCount && hiCount > latinCount) {
    return 'hi';
  }

  return base;
}

export function getSpeechLocale(language) {
  const normalized = normalizeLocaleTag(language).split('-')[0];
  return SPEECH_LOCALE_MAP[normalized] || 'en-IN';
}

export function getSpeechRecognitionConstructor(win = typeof window !== 'undefined' ? window : null) {
  if (!win) {
    return null;
  }
  return win.SpeechRecognition || win.webkitSpeechRecognition || null;
}

export function getSpeechSynthesisApi(win = typeof window !== 'undefined' ? window : null) {
  if (!win || !win.speechSynthesis || typeof win.SpeechSynthesisUtterance !== 'function') {
    return null;
  }
  return {
    synthesis: win.speechSynthesis,
    Utterance: win.SpeechSynthesisUtterance,
  };
}

function scoreVoiceNaturalness(voice) {
  const name = String(voice?.name || '');
  let score = 0;

  for (const rule of PREFERRED_VOICE_PATTERNS) {
    if (rule.pattern.test(name)) {
      score += rule.score;
    }
  }

  if (/espeak|festival|compact/i.test(name)) {
    score -= 15;
  }
  if (voice?.localService === false) {
    score += 4;
  }
  if (voice?.default === true) {
    score += 1;
  }
  return score;
}

function getVoiceTier(voiceLangNormalized, targetLocaleNormalized) {
  if (!voiceLangNormalized || !targetLocaleNormalized) {
    return 0;
  }

  // Tier 3: exact normalized locale match (e.g., en-in, hi-in, te-in)
  if (voiceLangNormalized === targetLocaleNormalized) {
    return 3;
  }

  const [voicePrimary, voiceRegion] = voiceLangNormalized.split('-');
  const [targetPrimary] = targetLocaleNormalized.split('-');

  if (!voicePrimary || voicePrimary !== targetPrimary) {
    return 0;
  }

  // Tier 2: same primary language with Indian region subtag
  if (voiceRegion === 'in') {
    return 2;
  }

  // Tier 1: same primary language in another region or bare tag (e.g., te, hi, en-us)
  return 1;
}

export function getMatchingNativeVoices(voices, language) {
  if (!Array.isArray(voices) || voices.length === 0) {
    return [];
  }

  const targetLocaleNormalized = normalizeLocaleTag(getSpeechLocale(language));

  const ranked = [];
  for (const voice of voices) {
    const voiceLangNormalized = normalizeLocaleTag(voice?.lang);
    const tier = getVoiceTier(voiceLangNormalized, targetLocaleNormalized);
    if (tier > 0) {
      ranked.push({
        voice,
        tier,
        naturalScore: scoreVoiceNaturalness(voice),
      });
    }
  }

  ranked.sort((a, b) => {
    if (b.tier !== a.tier) {
      return b.tier - a.tier;
    }
    if (b.naturalScore !== a.naturalScore) {
      return b.naturalScore - a.naturalScore;
    }
    return String(a.voice?.name || '').localeCompare(String(b.voice?.name || ''));
  });

  return ranked.map((entry) => entry.voice);
}

export function selectNativeVoice(voices, language, preferredVoiceKey = '') {
  const matching = getMatchingNativeVoices(voices, language);
  if (matching.length === 0) {
    return null;
  }

  if (preferredVoiceKey) {
    const chosen = matching.find(
      (v) => (v.voiceURI || v.name) === preferredVoiceKey || v.name === preferredVoiceKey,
    );
    if (chosen) {
      return chosen;
    }
  }

  return matching[0];
}

export function loadVoicesWithWait(synthesis, { timeoutMs = 800 } = {}) {
  if (!synthesis || typeof synthesis.getVoices !== 'function') {
    return Promise.resolve([]);
  }

  const immediate = synthesis.getVoices();
  if (Array.isArray(immediate) && immediate.length > 0) {
    return Promise.resolve(immediate);
  }

  return new Promise((resolve) => {
    let settled = false;
    let timerId = null;

    const finish = (voices) => {
      if (settled) {
        return;
      }
      settled = true;
      if (timerId !== null) {
        clearTimeout(timerId);
      }
      if (typeof synthesis.removeEventListener === 'function') {
        synthesis.removeEventListener('voiceschanged', onVoicesChanged);
      } else if (synthesis.onvoiceschanged === onVoicesChanged) {
        synthesis.onvoiceschanged = null;
      }
      resolve(Array.isArray(voices) ? voices : []);
    };

    const onVoicesChanged = () => {
      const updated = synthesis.getVoices();
      if (Array.isArray(updated) && updated.length > 0) {
        finish(updated);
      }
    };

    if (typeof synthesis.addEventListener === 'function') {
      synthesis.addEventListener('voiceschanged', onVoicesChanged, { once: true });
    } else {
      synthesis.onvoiceschanged = onVoicesChanged;
    }

    timerId = setTimeout(() => {
      finish(synthesis.getVoices());
    }, timeoutMs);
  });
}

export function mergeSpeechTranscript(existingText, spokenText) {
  const existing = String(existingText || '').trimEnd();
  const spoken = String(spokenText || '').trim();
  if (!spoken) {
    return existing;
  }
  if (!existing) {
    return spoken;
  }
  return `${existing} ${spoken}`;
}

export function cleanLocationTranscript(spokenLocation) {
  return String(spokenLocation || '')
    .replace(/[\r\n]+/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim()
    .replace(/[.।!?]+$/u, '')
    .trim();
}

export function hasNonLatinScript(text) {
  return /[\p{Script=Devanagari}\p{Script=Telugu}]/u.test(String(text || ''));
}

export function stripMarkdownForSpeech(markdownText) {
  const lines = String(markdownText || '')
    // Replace Markdown links [label](url) with spoken label only
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '$1')
    // Remove bare URLs
    .replace(/\bhttps?:\/\/\S+/gi, '')
    .replace(/\bwww\.\S+/gi, '')
    // Remove fenced/inline code markers
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]*)`/g, '$1')
    // Remove horizontal rules and markdown table separator lines
    .replace(/^\s*[-*_]{3,}\s*$/gm, '')
    .replace(/^\s*\|?(?:\s*:?-{2,}:?\s*\|)+\s*$/gm, '')
    // Convert table row pipes into natural pauses
    .replace(/\|/g, ', ')
    // Remove emphasis/strikethrough symbols without touching Indic characters/matras
    .replace(/[*_~]+/g, '')
    .split(/\r?\n/);

  const spokenLines = [];

  for (const rawLine of lines) {
    let line = rawLine
      .replace(/^\s*#{1,6}\s+/, '')
      .replace(/^\s*>\s?/, '')
      .replace(/^\s*[-*+•]\s+/, '')
      .replace(/\(\s*\)/g, '')
      .replace(/\[\s*\]/g, '')
      .replace(/\s{2,}/g, ' ')
      .trim();

    if (!line) {
      continue;
    }

    // Ensure headings, bullets, and numbered steps end with natural spoken pause punctuation
    if (!/[.!?।,:;]$/u.test(line)) {
      line = `${line}.`;
    }

    spokenLines.push(line);
  }

  return spokenLines
    .join(' ')
    .replace(/\s+([,.!?।])/gu, '$1')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

export function splitTextForSpeech(plainText, maxChunkLength = 220) {
  const normalized = String(plainText || '').trim();
  if (!normalized) {
    return [];
  }
  if (normalized.length <= maxChunkLength) {
    return [normalized];
  }

  const sentences = normalized.split(/(?<=[.!?।])\s+/u);
  const chunks = [];
  let current = '';

  for (const sentence of sentences) {
    const trimmed = sentence.trim();
    if (!trimmed) {
      continue;
    }

    if (trimmed.length > maxChunkLength) {
      if (current) {
        chunks.push(current);
        current = '';
      }
      const words = trimmed.split(/\s+/);
      let part = '';
      for (const word of words) {
        const candidate = part ? `${part} ${word}` : word;
        if (candidate.length > maxChunkLength && part) {
          chunks.push(part);
          part = word;
        } else {
          part = candidate;
        }
      }
      if (part) {
        chunks.push(part);
      }
      continue;
    }

    const candidate = current ? `${current} ${trimmed}` : trimmed;
    if (candidate.length > maxChunkLength && current) {
      chunks.push(current);
      current = trimmed;
    } else {
      current = candidate;
    }
  }

  if (current) {
    chunks.push(current);
  }

  return chunks;
}
