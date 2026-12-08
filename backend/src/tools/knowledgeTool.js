import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const knowledgePath = path.resolve(__dirname, '../data/agriculturalKnowledge.json');
const knowledgeBase = JSON.parse(fs.readFileSync(knowledgePath, 'utf8'));

const MIN_RELEVANCE_SCORE = 6;

const SUPPORTED_CROPS = new Set([
  'paddy',
  'rice',
  'cotton',
  'chilli',
  'groundnut',
  'maize',
  'general',
]);

const UNSUPPORTED_CROPS = new Set([
  'apple', 'apples', 'banana', 'bananas', 'brinjal', 'cabbage', 'cauliflower',
  'chickpea', 'citrus', 'coconut', 'coffee', 'eggplant', 'grape', 'grapes',
  'guava', 'lemon', 'mango', 'mangoes', 'millet', 'mustard', 'okra', 'onion',
  'onions', 'papaya', 'pigeonpea', 'pomegranate', 'potato', 'potatoes', 'pulses',
  'sorghum', 'soybean', 'sugarcane', 'sunflower', 'tea', 'tomato', 'tomatoes',
  'turmeric', 'wheat',
  'టమాటా', 'టమాటో', 'బంగాళాదుంప', 'ఉల్లి', 'గోధుమ', 'ఆపిల్', 'అరటి', 'మామిడి', 'చెరకు', 'వంకాయ', 'పసుపు',
  'टमाटर', 'आलू', 'प्याज', 'गेहूं', 'सेब', 'केला', 'आम', 'गन्ना', 'बैंगन', 'हल्दी',
]);

const ENGLISH_STOPWORDS = new Set([
  'a', 'an', 'and', 'are', 'as', 'at', 'be', 'but', 'by', 'can', 'could',
  'do', 'does', 'for', 'from', 'give', 'grow', 'growing', 'had', 'has', 'have',
  'help', 'how', 'if', 'in', 'into', 'is', 'it', 'its', 'me', 'my', 'no', 'not',
  'of', 'on', 'or', 'our', 'please', 'should', 'so', 'tell', 'that', 'the',
  'their', 'there', 'these', 'they', 'this', 'to', 'up', 'was', 'we', 'what',
  'when', 'where', 'which', 'who', 'why', 'will', 'with', 'would', 'you', 'your',
]);

const GENERIC_OPERATIONAL_WORDS = new Set([
  'advisory', 'crop', 'crops', 'disease', 'drainage', 'fertilizer', 'field',
  'flower', 'flowering', 'fruit', 'heat', 'humidity', 'ipm', 'irrigation',
  'leaf', 'leaves', 'moisture', 'nursery', 'pest', 'pests', 'rain', 'rainfall',
  'soil', 'spray', 'spraying', 'trap', 'water', 'weather', 'wind',
  'ఆకు', 'ఆకులు', 'ఎండ', 'గాలి', 'నీటి', 'నీరు', 'నీటిపారుదల', 'పూత', 'పురుగు',
  'పురుగులు', 'పిచికారీ', 'తెగులు', 'వర్షం', 'వాతావరణం',
  'कीट', 'गर्मी', 'छिड़काव', 'जल', 'निकासी', 'पत्ती', 'पत्तियां', 'बारिश',
  'मौसम', 'रोग', 'सिंचाई', 'हवा',
]);

const CROP_ALIASES = new Map([
  ['paddy', 'paddy'],
  ['rice', 'rice'],
  ['వరి', 'paddy'],
  ['ధాన్యం', 'paddy'],
  ['धान', 'paddy'],
  ['चावल', 'rice'],
  ['cotton', 'cotton'],
  ['పత్తి', 'cotton'],
  ['कपास', 'cotton'],
  ['chilli', 'chilli'],
  ['chillies', 'chilli'],
  ['chili', 'chilli'],
  ['mirchi', 'chilli'],
  ['మిరప', 'chilli'],
  ['మిర్చి', 'chilli'],
  ['मिर्च', 'chilli'],
  ['groundnut', 'groundnut'],
  ['groundnuts', 'groundnut'],
  ['peanut', 'groundnut'],
  ['peanuts', 'groundnut'],
  ['వేరుశనగ', 'groundnut'],
  ['పల్లీ', 'groundnut'],
  ['मूंगफली', 'groundnut'],
  ['maize', 'maize'],
  ['corn', 'maize'],
  ['మొక్కజొన్న', 'maize'],
  ['मक्का', 'maize'],
  ['general', 'general'],
]);

const INDIC_CROP_STEMS = [
  { stem: 'వరి', crop: 'paddy' },
  { stem: 'ధాన్య', crop: 'paddy' },
  { stem: 'పత్తి', crop: 'cotton' },
  { stem: 'మిరప', crop: 'chilli' },
  { stem: 'మిర్చి', crop: 'chilli' },
  { stem: 'వేరుశనగ', crop: 'groundnut' },
  { stem: 'పల్లీ', crop: 'groundnut' },
  { stem: 'మొక్కజొన్న', crop: 'maize' },
  { stem: 'धान', crop: 'paddy' },
  { stem: 'चावल', crop: 'rice' },
  { stem: 'कपास', crop: 'cotton' },
  { stem: 'मिर्च', crop: 'chilli' },
  { stem: 'मूंगफली', crop: 'groundnut' },
  { stem: 'मक्का', crop: 'maize' },
];

const INDIC_SUFFIX_REGEX = /^(లో|లోకి|లోన|కు|కి|ని|ను|పై|పైన|తో|లు|ల|పంట|పు|ों|ें|ां|ों में)?$/u;

export function tokenize(text) {
  const rawTokens =
    String(text || '')
      .toLowerCase()
      .normalize('NFC')
      .match(/[\p{L}\p{N}\p{M}]+/gu) || [];

  return [...new Set(rawTokens.filter((token) => token.length >= 2 && !ENGLISH_STOPWORDS.has(token)))];
}

function resolveCropAlias(rawToken) {
  if (!rawToken) {
    return '';
  }
  const token = String(rawToken).trim().toLowerCase().normalize('NFC');
  const direct = CROP_ALIASES.get(token);
  if (direct) {
    return direct;
  }

  for (const { stem, crop } of INDIC_CROP_STEMS) {
    if (token.startsWith(stem)) {
      const suffix = token.slice(stem.length);
      if (INDIC_SUFFIX_REGEX.test(suffix)) {
        return crop;
      }
    }
  }

  return '';
}

function expandCropEquivalents(cropName) {
  if (cropName === 'paddy' || cropName === 'rice') {
    return ['paddy', 'rice'];
  }
  return cropName ? [cropName] : [];
}

const indexedEntries = knowledgeBase.map((entry) => {
  const cropSet = new Set(entry.crops.map((c) => c.toLowerCase()));
  const singleKeywordSet = new Set();
  const multiWordPhrases = [];

  for (const kw of entry.keywords) {
    const normalized = kw.toLowerCase().normalize('NFC').trim();
    const kwTokens = tokenize(normalized);
    if (kwTokens.length > 1) {
      multiWordPhrases.push(kwTokens);
    } else if (kwTokens.length === 1) {
      singleKeywordSet.add(kwTokens[0]);
    }
  }

  const titleTokenSet = new Set(tokenize(entry.title));
  const guidanceTokenSet = new Set(tokenize(entry.guidance.join(' ')));

  return {
    entry,
    isGeneral: cropSet.has('general'),
    cropSet,
    singleKeywordSet,
    multiWordPhrases,
    titleTokenSet,
    guidanceTokenSet,
  };
});

export async function runKnowledgeTool({ query, crop, topic }, { signal } = {}) {
  if (signal?.aborted) {
    throw signal.reason || new DOMException('The operation was aborted', 'AbortError');
  }

  const queryTokens = tokenize(query);
  const normalizedTopic = topic ? String(topic).trim().toLowerCase() : '';

  const explicitCropArg = crop ? String(crop).trim().toLowerCase().normalize('NFC') : '';
  const resolvedCropArg = explicitCropArg ? resolveCropAlias(explicitCropArg) : '';

  // Reject explicitly unsupported crop argument (e.g., crop: "tomato")
  if (explicitCropArg && !SUPPORTED_CROPS.has(resolvedCropArg)) {
    return {
      found: false,
      query,
      matches: [],
      message: `Crop "${crop}" is not covered in the FarmSaathi curated knowledge base (supported crops: paddy/rice, cotton, chilli, groundnut, maize). Consult a local KVK or Agriculture Officer.`,
    };
  }

  const queryCropSet = new Set();
  for (const token of queryTokens) {
    const mapped = resolveCropAlias(token);
    if (mapped && mapped !== 'general') {
      for (const eq of expandCropEquivalents(mapped)) {
        queryCropSet.add(eq);
      }
    }
  }
  if (resolvedCropArg && resolvedCropArg !== 'general') {
    for (const eq of expandCropEquivalents(resolvedCropArg)) {
      queryCropSet.add(eq);
    }
  }

  const hasUnsupportedCropInQuery = queryTokens.some((token) => UNSUPPORTED_CROPS.has(token));
  if (hasUnsupportedCropInQuery && queryCropSet.size === 0) {
    return {
      found: false,
      query,
      matches: [],
      message:
        'This crop is not covered in the FarmSaathi curated knowledge base (supported crops: paddy/rice, cotton, chilli, groundnut, maize). Consult a local KVK or Agriculture Officer.',
    };
  }

  const scored = indexedEntries
    .map(
      ({
        entry,
        isGeneral,
        cropSet,
        singleKeywordSet,
        multiWordPhrases,
        titleTokenSet,
        guidanceTokenSet,
      }) => {
        // When a specific supported crop is requested, exclude entries for unrelated crops.
        if (queryCropSet.size > 0 && !isGeneral) {
          const matchesRequestedCrop = [...queryCropSet].some((c) => cropSet.has(c));
          if (!matchesRequestedCrop) {
            return { entry, score: 0 };
          }
        }

        let score = 0;
        let hasSpecificSignal = false;

        if (resolvedCropArg && cropSet.has(resolvedCropArg)) {
          score += 12;
          hasSpecificSignal = true;
        }

        if (normalizedTopic && entry.topic.toLowerCase() === normalizedTopic) {
          score += 6;
        }

        for (const qCrop of queryCropSet) {
          if (cropSet.has(qCrop)) {
            score += 10;
            hasSpecificSignal = true;
          }
        }

        for (const phraseTokens of multiWordPhrases) {
          if (phraseTokens.every((pt) => queryTokens.includes(pt))) {
            score += 10;
            hasSpecificSignal = true;
          }
        }

        for (const token of queryTokens) {
          const isGeneric = GENERIC_OPERATIONAL_WORDS.has(token);

          if (singleKeywordSet.has(token)) {
            if (isGeneral) {
              score += 6;
              hasSpecificSignal = true;
            } else if (!isGeneric) {
              score += 6;
              hasSpecificSignal = true;
            } else {
              score += 2;
            }
          }

          if (titleTokenSet.has(token) && !isGeneric) {
            score += 4;
            hasSpecificSignal = true;
          }

          if (guidanceTokenSet.has(token) && !isGeneric) {
            score += 1;
          }
        }

        // Crop-specific entries require a crop match or distinctive non-generic signal.
        if (!isGeneral && !hasSpecificSignal) {
          return { entry, score: 0 };
        }

        return { entry, score };
      },
    )
    .filter((item) => item.score >= MIN_RELEVANCE_SCORE)
    .sort((a, b) => b.score - a.score)
    .slice(0, 4);

  if (scored.length === 0) {
    return {
      found: false,
      query,
      matches: [],
      message:
        'No curated entries matched this query above the relevance threshold. Advise cautiously and recommend consulting a local KVK or Agriculture Officer.',
    };
  }

  return {
    found: true,
    query,
    matchCount: scored.length,
    matches: scored.map(({ entry }) => ({
      id: entry.id,
      title: entry.title,
      crops: entry.crops,
      topic: entry.topic,
      region: entry.region,
      guidance: entry.guidance,
      caution: entry.caution,
      sourceName: entry.sourceName,
      sourceUrl: entry.sourceUrl,
    })),
  };
}
