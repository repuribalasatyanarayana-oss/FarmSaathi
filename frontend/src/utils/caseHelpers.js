const SUPPORTED_CROPS = new Set(['paddy', 'cotton', 'chilli', 'groundnut', 'maize']);

export function isSafeExternalHref(href) {
  if (typeof href !== 'string') {
    return false;
  }
  return href.startsWith('https://') || href.startsWith('http://');
}

export function linkifyBareUrls(markdownText) {
  return String(markdownText || '').replace(
    /(^|[\s(])((https?:\/\/)[^\s<>()]+?)([.,;:!?)]*(?=\s|$))/gm,
    (match, prefix, url, _proto, trailing) => {
      if (prefix === '(') {
        return match;
      }
      return `${prefix}[${url}](${url})${trailing}`;
    },
  );
}

const CROP_PATTERNS = [
  { crop: 'paddy', pattern: /\b(paddy|rice)\b|వరి|ధాన్య|धान|चावल/iu },
  { crop: 'cotton', pattern: /\bcotton\b|పత్తి|कपास/iu },
  { crop: 'chilli', pattern: /\b(chilli|chillies|chili|mirchi)\b|మిరప|మిర్చి|मिर्च/iu },
  { crop: 'groundnut', pattern: /\b(groundnut|groundnuts|peanut|peanuts)\b|వేరుశనగ|పల్లీ|मूंगफली/iu },
  { crop: 'maize', pattern: /\b(maize|corn)\b|మొక్కజొన్న|मक्का/iu },
];

function normalizeSupportedCrop(value) {
  if (typeof value !== 'string') {
    return null;
  }
  const normalized = value.trim().toLowerCase();
  if (normalized === 'rice') {
    return 'paddy';
  }
  return SUPPORTED_CROPS.has(normalized) ? normalized : null;
}

export function detectSupportedCrop({ trace, question } = {}) {
  const toolCalls = Array.isArray(trace?.toolCalls) ? trace.toolCalls : [];

  for (const step of toolCalls) {
    const inputCrop = normalizeSupportedCrop(step?.input?.crop);
    if (inputCrop) {
      return inputCrop;
    }

    const firstMatchCrops = step?.observation?.matches?.[0]?.crops;
    if (Array.isArray(firstMatchCrops)) {
      for (const candidate of firstMatchCrops) {
        const mapped = normalizeSupportedCrop(candidate);
        if (mapped) {
          return mapped;
        }
      }
    }
  }

  const text = String(question || '');
  for (const { crop, pattern } of CROP_PATTERNS) {
    if (pattern.test(text)) {
      return crop;
    }
  }

  return null;
}

export function getLocalizedApiError(err, t) {
  if (err?.code === 'AUTH_REQUIRED' || err?.name === 'AuthRequiredError') {
    return t('authRequired');
  }
  if (err?.name === 'TypeError' && /fetch|network/i.test(String(err?.message || ''))) {
    return t('networkError');
  }
  return err?.message || t('networkError');
}

export const INITIAL_HISTORY_STATE = Object.freeze({
  isOpen: false,
  loading: false,
  hasLoaded: false,
  cases: [],
  error: '',
  confirmDeleteId: null,
  deletingId: null,
  deleteError: '',
});

export function historyReducer(state, action) {
  switch (action.type) {
    case 'RESET':
      return { ...INITIAL_HISTORY_STATE };
    case 'TOGGLE_OPEN':
      return { ...state, isOpen: !state.isOpen };
    case 'LOAD_START':
      return { ...state, isOpen: true, loading: true, error: '' };
    case 'LOAD_SUCCESS':
      return {
        ...state,
        loading: false,
        hasLoaded: true,
        cases: Array.isArray(action.cases) ? action.cases : [],
        error: '',
      };
    case 'LOAD_ERROR':
      return {
        ...state,
        loading: false,
        error: action.error || '',
      };
    case 'PREPEND_SAVED':
      if (!action.savedCase) {
        return state;
      }
      return {
        ...state,
        cases: [action.savedCase, ...state.cases.filter((c) => c.id !== action.savedCase.id)],
      };
    case 'ASK_DELETE':
      return {
        ...state,
        confirmDeleteId: action.caseId,
        deleteError: '',
      };
    case 'CANCEL_DELETE':
      return {
        ...state,
        confirmDeleteId: null,
        deleteError: '',
      };
    case 'DELETE_START':
      return {
        ...state,
        deletingId: action.caseId,
        deleteError: '',
      };
    case 'DELETE_SUCCESS':
      return {
        ...state,
        deletingId: null,
        confirmDeleteId: null,
        deleteError: '',
        cases: state.cases.filter((c) => c.id !== action.caseId),
      };
    case 'DELETE_ERROR':
      return {
        ...state,
        deletingId: null,
        deleteError: action.error || '',
      };
    default:
      return state;
  }
}
