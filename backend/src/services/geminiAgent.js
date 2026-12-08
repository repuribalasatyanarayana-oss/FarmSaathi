import {
  createPartFromBase64,
  createPartFromFunctionResponse,
  FunctionCallingConfigMode,
  GoogleGenAI,
} from '@google/genai';
import { z } from 'zod';
import { env } from '../config/env.js';
import { executeRegisteredTool, functionDeclarations } from '../tools/registry.js';

const MAX_ITERATIONS = 5;
const MAX_RETRY_ATTEMPTS = 2;
const BASE_RETRY_DELAY_MS = 600;
const MAX_RETRY_DELAY_MS = 2_500;
const MIN_POST_BACKOFF_BUDGET_MS = 250;

const RETRYABLE_NETWORK_CODES = new Set([
  'ECONNRESET',
  'ECONNREFUSED',
  'ETIMEDOUT',
  'EAI_AGAIN',
  'ENOTFOUND',
  'EPIPE',
  'UND_ERR_CONNECT_TIMEOUT',
  'UND_ERR_HEADERS_TIMEOUT',
  'UND_ERR_BODY_TIMEOUT',
  'UND_ERR_SOCKET',
]);

const LANGUAGE_NAMES = {
  en: 'English',
  hi: 'Hindi (हिन्दी)',
  te: 'Telugu (తెలుగు)',
};

const LANGUAGE_STYLE_GUIDES = {
  en: [
    'Use clear, natural Indian English suitable for farmers and local extension workers.',
    'Write concise sentences suited for clear Indian English (en-IN) speech playback.',
  ].join(' '),
  hi: [
    'Use natural, everyday Indian Hindi spoken by farmers.',
    'Avoid awkward word-for-word literal translations from English.',
    'Explain technical agricultural terms in simple, familiar Hindi while keeping key crop and pest names understandable.',
  ].join(' '),
  te: [
    'Use natural, conversational Indian Telugu familiar to farmers in Andhra Pradesh (వాడుక భాష).',
    'Prefer commonly spoken Andhra Telugu expressions rather than stiff textbook phrasing.',
    'Avoid awkward word-for-word English translations and excessive Sanskritised or overly formal Telugu.',
    'Explain technical agricultural terminology in simple, clear Telugu while keeping common crop and pest names understandable.',
  ].join(' '),
};

const REGISTERED_TOOL_NAMES = [
  'get_weather_intelligence',
  'search_agricultural_knowledge',
  'search_farmer_case_history',
];

const imageObservationSchema = z.object({
  visiblePlantFeatures: z.string().trim().max(400).default(''),
  visibleDamageOrDiscoloration: z.string().trim().max(400).default(''),
  possiblePatterns: z.string().trim().max(400).default(''),
  imageQualityLimitations: z.string().trim().max(400).default(''),
  additionalObservationsNeeded: z.string().trim().max(400).default(''),
});

const planSchema = z.object({
  goal: z.string().trim().min(1),
  steps: z.array(z.string().trim().min(1)).min(1).max(5),
  expectedTools: z
    .array(z.enum(REGISTERED_TOOL_NAMES))
    .max(4)
    .default([]),
  imageObservations: imageObservationSchema.optional(),
});

function formatImageObservationsText(observations) {
  if (!observations || typeof observations !== 'object') {
    return 'Visual observations could not be extracted cleanly from the uploaded photo. Mention image uncertainty and ask the farmer for clearer symptom details.';
  }

  const lines = [
    observations.visiblePlantFeatures
      ? `- Visible plant features: ${observations.visiblePlantFeatures}`
      : null,
    observations.visibleDamageOrDiscoloration
      ? `- Visible leaf/plant damage or discoloration: ${observations.visibleDamageOrDiscoloration}`
      : null,
    observations.possiblePatterns
      ? `- Possible non-definitive patterns: ${observations.possiblePatterns}`
      : null,
    observations.imageQualityLimitations
      ? `- Image quality limitations & uncertainty: ${observations.imageQualityLimitations}`
      : null,
    observations.additionalObservationsNeeded
      ? `- Additional field observations needed: ${observations.additionalObservationsNeeded}`
      : null,
  ].filter(Boolean);

  if (lines.length === 0) {
    return 'Visual observations could not be extracted cleanly from the uploaded photo. Mention image uncertainty and ask the farmer for clearer symptom details.';
  }

  return lines.join('\n');
}

function createAbortError(signal, fallbackMessage = 'The operation was aborted') {
  if (signal?.reason instanceof Error && signal.reason.name === 'AbortError') {
    return signal.reason;
  }
  return new DOMException(fallbackMessage, 'AbortError');
}

function throwIfAborted(signal) {
  if (signal?.aborted) {
    throw createAbortError(signal);
  }
}

function isAbortError(error, signal) {
  return Boolean(signal?.aborted || error?.name === 'AbortError');
}

function waitWithAbort(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(createAbortError(signal));
      return;
    }

    const onAbort = () => {
      clearTimeout(timer);
      reject(createAbortError(signal));
    };

    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);

    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export function isRetryableGeminiError(error) {
  if (!error || error?.name === 'AbortError') {
    return false;
  }

  const diagnostics = extractSafeGeminiDiagnostics(error, 'retryCheck');
  const status = diagnostics.httpStatus;
  const code = String(diagnostics.providerCode || '').toUpperCase();
  const msg = String(diagnostics.message || '').toLowerCase();

  // Explicit permanent failures: never retry
  if (
    code === 'INVALID_ARGUMENT' ||
    code === 'FAILED_PRECONDITION' ||
    code === 'PERMISSION_DENIED' ||
    code === 'UNAUTHENTICATED' ||
    code === 'NOT_FOUND' ||
    msg.includes('api_key_invalid') ||
    msg.includes('api key not valid') ||
    msg.includes('invalid argument') ||
    msg.includes('invalid image') ||
    msg.includes('unable to process input image') ||
    msg.includes('unsupported')
  ) {
    return false;
  }

  if (status !== null) {
    if (status === 429) {
      if (
        msg.includes('billing') ||
        msg.includes('free_tier') ||
        msg.includes('insufficient_quota') ||
        msg.includes('spending cap') ||
        msg.includes('limit: 0')
      ) {
        return false;
      }
      return true;
    }

    if (status === 408 || (status >= 500 && status < 600)) {
      return true;
    }

    if (status >= 400 && status < 500) {
      return false;
    }
  }

  if (code === 'UNAVAILABLE' || code === 'INTERNAL' || code === 'RESOURCE_EXHAUSTED') {
    return true;
  }

  if (RETRYABLE_NETWORK_CODES.has(code)) {
    return true;
  }

  return /high demand|temporarily unavailable|fetch failed|econnreset|etimedout|socket hang up|network/i.test(
    msg,
  );
}

export async function callGeminiWithRetry(
  fn,
  signal,
  {
    maxRetries = MAX_RETRY_ATTEMPTS,
    baseDelayMs = BASE_RETRY_DELAY_MS,
    maxDelayMs = MAX_RETRY_DELAY_MS,
    deadlineAt,
    random = Math.random,
  } = {},
) {
  let attempt = 0;

  while (true) {
    throwIfAborted(signal);
    if (deadlineAt && Date.now() >= deadlineAt) {
      const deadlineErr = new Error('Agent request deadline exceeded.');
      deadlineErr.statusCode = 504;
      throw deadlineErr;
    }

    try {
      return await fn();
    } catch (error) {
      if (isAbortError(error, signal)) {
        throw createAbortError(signal);
      }

      if (attempt >= maxRetries || !isRetryableGeminiError(error)) {
        throw error;
      }

      const exponentialMs = Math.min(maxDelayMs, baseDelayMs * 2 ** attempt);
      const jitterRatio = 0.75 + Math.min(1, Math.max(0, random())) * 0.5;
      const delayMs = Math.min(maxDelayMs, Math.max(1, Math.round(exponentialMs * jitterRatio)));

      if (deadlineAt) {
        const remainingMs = deadlineAt - Date.now();
        if (remainingMs <= delayMs + MIN_POST_BACKOFF_BUDGET_MS) {
          throw error;
        }
      }

      attempt += 1;
      await waitWithAbort(delayMs, signal);
      throwIfAborted(signal);

      if (deadlineAt && Date.now() >= deadlineAt) {
        throw error;
      }
    }
  }
}

function sanitizeDiagnosticText(raw) {
  return String(raw || '')
    .replace(/AIza[0-9A-Za-z_-]+/g, '[REDACTED]')
    .replace(/sb_(secret|publishable)_[A-Za-z0-9_-]+/g, '[REDACTED]')
    .replace(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, '[REDACTED]')
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED]')
    .replace(/(api_?key|key|token|secret|password|authorization)=([^&\s]+)/gi, '$1=[REDACTED]')
    .replace(/[\r\n]+/g, ' ')
    .trim()
    .slice(0, 240);
}

function extractSafeGeminiDiagnostics(error, operation) {
  const errorName = typeof error?.name === 'string' && error.name ? error.name : 'Error';
  const httpStatus =
    typeof error?.status === 'number'
      ? error.status
      : typeof error?.statusCode === 'number'
        ? error.statusCode
        : null;

  let providerCode =
    typeof error?.code === 'string' || typeof error?.code === 'number'
      ? String(error.code)
      : typeof error?.cause?.code === 'string'
        ? error.cause.code
        : null;

  let rawMessage = typeof error?.message === 'string' ? error.message : 'Unexpected provider error';

  // @google/genai ApiError often embeds a JSON body in error.message
  if (rawMessage.trim().startsWith('{')) {
    try {
      const parsed = JSON.parse(rawMessage);
      const apiErr = parsed?.error && typeof parsed.error === 'object' ? parsed.error : parsed;
      if (apiErr?.status || apiErr?.code) {
        providerCode = String(apiErr.status ?? apiErr.code);
      }
      if (typeof apiErr?.message === 'string' && apiErr.message.trim()) {
        rawMessage = apiErr.message;
      }
    } catch {
      // Keep rawMessage when not valid JSON
    }
  }

  return {
    operation: operation || 'unknown',
    errorName,
    httpStatus,
    providerCode,
    message: sanitizeDiagnosticText(rawMessage),
  };
}

function sanitizeGeminiError(error, operation) {
  const diagnostics = extractSafeGeminiDiagnostics(error, operation);
  console.error('[FarmSaathi Gemini Error]', JSON.stringify(diagnostics));

  const status = diagnostics.httpStatus ?? undefined;
  const msg = typeof error?.message === 'string' ? error.message.toLowerCase() : '';

  if (
    status === 401 ||
    status === 403 ||
    msg.includes('api_key_invalid') ||
    msg.includes('api key not valid') ||
    msg.includes('unauthenticated') ||
    msg.includes('permission_denied')
  ) {
    const err = new Error('Gemini API authentication failed on the server.');
    err.statusCode = 502;
    return err;
  }

  if (status === 429 || msg.includes('resource_exhausted') || msg.includes('quota')) {
    const err = new Error('Gemini API quota exceeded. Please try again shortly.');
    err.statusCode = 429;
    return err;
  }

  if (status === 404 || msg.includes('not_found') || msg.includes('not supported')) {
    const err = new Error(`Configured Gemini model "${env.GEMINI_MODEL}" is unavailable.`);
    err.statusCode = 502;
    return err;
  }

  if (
    status === 503 ||
    diagnostics.providerCode === 'UNAVAILABLE' ||
    msg.includes('high demand')
  ) {
    const err = new Error('Gemini AI service is temporarily experiencing high demand. Please try again shortly.');
    err.statusCode = 503;
    return err;
  }

  const err = new Error('Unable to reach the Gemini AI service right now.');
  err.statusCode = 502;
  return err;
}

function buildSystemInstruction(language, { hasImage = false } = {}) {
  const targetLanguage = LANGUAGE_NAMES[language] || 'English';
  const styleGuide = LANGUAGE_STYLE_GUIDES[language] || LANGUAGE_STYLE_GUIDES.en;

  const lines = [
    'You are FarmSaathi, a single helpful agricultural assistant for farmers in India, with priority focus on Andhra Pradesh and Telangana crops (especially paddy/rice, cotton, chilli, groundnut, and maize).',
    `Respond clearly and naturally in ${targetLanguage}. ${styleGuide}`,
    'Available tools:',
    '- get_weather_intelligence: resolves a location name and retrieves real current weather and 1-to-7-day forecast data from Open-Meteo.',
    '- search_agricultural_knowledge: searches FarmSaathi’s curated, extension-sourced agricultural knowledge base using English keywords.',
    '- search_farmer_case_history: retrieves the authenticated farmer’s own previously saved cases (newest first).',
    'Tool-use rules:',
    '- Use tools whenever weather data or crop/farming guidance is relevant. Never invent weather measurements, forecast numbers, or source URLs.',
    '- Invoke search_farmer_case_history ONLY when the farmer explicitly asks to refer to, compare, continue, or recall previous farming cases. Never call it automatically for ordinary questions.',
    '- When search_farmer_case_history returns no saved cases, state that honestly. Never present a historical advisory as guaranteed to be correct for current conditions.',
    '- When reporting knowledge-base guidance, cite the exact sourceName and sourceUrl returned by search_agricultural_knowledge.',
    '- If a tool returns not-found, validation error, or empty results, state that limitation honestly.',
    'Agricultural safety rules (mandatory):',
    '- Never claim a definitive crop disease or pest diagnosis from text descriptions alone.',
    '- Never prescribe dangerous chemical pesticides, banned substances, or specific chemical spray dosages.',
    '- Communicate uncertainty clearly when field symptoms overlap or local soil/crop conditions vary.',
    '- Recommend consulting a local Krishi Vigyan Kendra (KVK), Rythu Bharosa Kendra (AP), Rythu Vedika (Telangana), or Agriculture/Horticulture Officer for field inspection or chemical recommendations.',
    '- Never claim to be multiple separate agents; you are one FarmSaathi assistant using tools.',
  ];

  if (hasImage) {
    lines.push(
      'Crop image-analysis safety rules (mandatory when a crop photo is attached):',
      '- First describe the clearly visible symptoms on leaves, stems, soil, or plant parts shown in the uploaded photo.',
      '- Discuss possible causes (such as pest pressure, fungal/viral symptoms, nutrient stress, or moisture issues) rather than claiming a definitive single-disease diagnosis.',
      '- Explicitly mention image quality limitations (lighting, blur, camera distance, or partial leaf angle) and remaining uncertainty.',
      '- Ask helpful follow-up field observations when needed (such as crop age/stage, how many days symptoms have appeared, underside of leaves, and recent irrigation or rainfall).',
      '- Call search_agricultural_knowledge with relevant English crop and symptom keywords to ground IPM and management guidance, and never prescribe high-toxicity pesticides or unverified chemical spray dosages.',
    );
  }

  return lines.join('\n');
}

async function generateActionPlan(ai, { question, location, language, image, signal, retryOptions }) {
  const targetLanguage = LANGUAGE_NAMES[language] || 'English';
  const hasImage = Boolean(image?.data && image?.mimeType);

  const prompt = [
    `Create a concise user-facing action plan in ${targetLanguage} for answering this farmer query.`,
    'Do not include hidden reasoning or chain-of-thought. Output only brief actionable steps.',
    'Available tool names: get_weather_intelligence, search_agricultural_knowledge, search_farmer_case_history.',
    'Include search_farmer_case_history only if the farmer explicitly asks about previous/past cases.',
    hasImage
      ? [
          'A crop photograph is attached for single-pass visual inspection.',
          'Also provide concise, factual visual observations in imageObservations covering:',
          '- visiblePlantFeatures: clearly visible plant parts and crop appearance',
          '- visibleDamageOrDiscoloration: visible spots, curling, yellowing, lesions, pests, or wilting',
          '- possiblePatterns: non-definitive possible causes (never state a definitive disease diagnosis)',
          '- imageQualityLimitations: blur, lighting, glare, distance, or partial-view uncertainty',
          '- additionalObservationsNeeded: follow-up field details needed (leaf underside, crop stage, duration, moisture)',
        ].join('\n')
      : null,
    `Farmer question: ${question}`,
    location ? `Provided location: ${location}` : 'Provided location: none',
  ]
    .filter(Boolean)
    .join('\n');

  const planContents = hasImage
    ? [
        {
          role: 'user',
          parts: [{ text: prompt }, createPartFromBase64(image.data, image.mimeType)],
        },
      ]
    : prompt;

  const responseSchemaProperties = {
    goal: { type: 'string' },
    steps: { type: 'array', items: { type: 'string' } },
    expectedTools: {
      type: 'array',
      items: {
        type: 'string',
        enum: REGISTERED_TOOL_NAMES,
      },
    },
  };

  const requiredFields = ['goal', 'steps', 'expectedTools'];

  if (hasImage) {
    responseSchemaProperties.imageObservations = {
      type: 'object',
      properties: {
        visiblePlantFeatures: { type: 'string' },
        visibleDamageOrDiscoloration: { type: 'string' },
        possiblePatterns: { type: 'string' },
        imageQualityLimitations: { type: 'string' },
        additionalObservationsNeeded: { type: 'string' },
      },
      required: [
        'visiblePlantFeatures',
        'visibleDamageOrDiscoloration',
        'possiblePatterns',
        'imageQualityLimitations',
        'additionalObservationsNeeded',
      ],
    };
    requiredFields.push('imageObservations');
  }

  const response = await callGeminiWithRetry(
    () =>
      ai.models.generateContent({
        model: env.GEMINI_MODEL,
        contents: planContents,
        config: {
          abortSignal: signal,
          temperature: 0.2,
          responseMimeType: 'application/json',
          responseJsonSchema: {
            type: 'object',
            properties: responseSchemaProperties,
            required: requiredFields,
          },
        },
      }),
    signal,
    retryOptions,
  );

  const fallbackPlan = {
    goal: question,
    steps: ['Check relevant weather and curated agricultural extension guidance.'],
    expectedTools: [],
    ...(hasImage
      ? {
          imageObservations: {
            visiblePlantFeatures: '',
            visibleDamageOrDiscoloration: '',
            possiblePatterns: '',
            imageQualityLimitations:
              'Visual details could not be parsed cleanly from the uploaded photo.',
            additionalObservationsNeeded:
              'Ask the farmer to describe visible leaf symptoms, crop stage, and field moisture.',
          },
        }
      : {}),
  };

  const rawText = response?.text?.trim();
  if (!rawText) {
    return fallbackPlan;
  }

  try {
    const parsed = planSchema.safeParse(JSON.parse(rawText));
    if (parsed.success) {
      return parsed.data;
    }
  } catch {
    // Fall back to a plain summary if JSON parsing fails
  }

  return fallbackPlan;
}

export async function runFarmingAgent(
  { question, language, location, image },
  {
    aiClient,
    signal,
    toolExecutor = executeRegisteredTool,
    userContext,
    onOperation,
    timeoutMs,
    retryOptions,
  } = {},
) {
  throwIfAborted(signal);

  if (!aiClient && !env.GEMINI_API_KEY) {
    const err = new Error('GEMINI_API_KEY is not configured on the backend.');
    err.statusCode = 503;
    throw err;
  }

  const ai = aiClient ?? new GoogleGenAI({ apiKey: env.GEMINI_API_KEY });
  const hasImage = Boolean(image?.data && image?.mimeType);
  const systemInstruction = buildSystemInstruction(language, { hasImage });
  const effectiveTimeoutMs =
    timeoutMs ?? (hasImage ? env.IMAGE_AGENT_TIMEOUT_MS : env.AGENT_TIMEOUT_MS);
  const effectiveRetryOptions = {
    deadlineAt: Date.now() + effectiveTimeoutMs,
    ...retryOptions,
  };

  onOperation?.('generateActionPlan');
  let plan;
  try {
    plan = await generateActionPlan(ai, {
      question,
      location,
      language,
      image,
      signal,
      retryOptions: effectiveRetryOptions,
    });
  } catch (error) {
    if (isAbortError(error, signal)) {
      throw createAbortError(signal);
    }
    throw sanitizeGeminiError(error, 'generateActionPlan');
  }

  const basePrompt = location
    ? `Location: ${location}\nQuestion: ${question}`
    : `Question: ${question}`;

  const userPrompt = hasImage
    ? [
        basePrompt,
        '',
        'Uploaded Crop Photo Observations (from single-pass visual inspection — non-definitive):',
        formatImageObservationsText(plan.imageObservations),
      ].join('\n')
    : basePrompt;

  // Main AUTO tool-calling loop receives text observations only (image is sent once in planning)
  const contents = [{ role: 'user', parts: [{ text: userPrompt }] }];
  const toolSteps = [];
  const errors = [];
  let iterations = 0;
  let finalResponse = '';
  let stoppedReason = 'completed';
  let currentOperation = 'generateContent';
  onOperation?.(currentOperation);

  try {
    while (iterations < MAX_ITERATIONS) {
      throwIfAborted(signal);
      iterations += 1;

      const response = await callGeminiWithRetry(
        () =>
          ai.models.generateContent({
            model: env.GEMINI_MODEL,
            contents,
            config: {
              abortSignal: signal,
              systemInstruction,
              temperature: 0.3,
              tools: [{ functionDeclarations }],
              toolConfig: {
                functionCallingConfig: {
                  mode: FunctionCallingConfigMode.AUTO,
                },
              },
            },
          }),
        signal,
        effectiveRetryOptions,
      );

      throwIfAborted(signal);

      const candidateContent = response?.candidates?.[0]?.content;
      if (candidateContent) {
        contents.push(candidateContent);
      }

      const functionCalls = response?.functionCalls || [];
      if (functionCalls.length === 0) {
        finalResponse = response?.text?.trim() || '';
        stoppedReason = 'completed';
        break;
      }

      const functionResponseParts = [];

      for (const call of functionCalls) {
        throwIfAborted(signal);
        const toolName = call?.name || 'unknown_tool';
        const callId = call?.id || `${toolName}-${iterations}-${toolSteps.length + 1}`;
        const rawArgs = call?.args ?? {};
        const startedAt = Date.now();

        const result = await toolExecutor(toolName, rawArgs, { signal, userContext });
        throwIfAborted(signal);
        const durationMs = Date.now() - startedAt;

        if (result.ok) {
          toolSteps.push({
            iteration: iterations,
            toolName,
            input: result.validatedArgs,
            status: 'success',
            observation: result.data,
            error: null,
            durationMs,
          });

          functionResponseParts.push(
            createPartFromFunctionResponse(callId, toolName, { output: result.data }),
          );
        } else {
          const errorPayload = {
            error: result.error,
            ...(result.details ? { details: result.details } : {}),
          };

          errors.push({
            iteration: iterations,
            toolName,
            message: result.error,
          });

          toolSteps.push({
            iteration: iterations,
            toolName,
            input: result.validatedArgs,
            status: 'error',
            observation: null,
            error: errorPayload,
            durationMs,
          });

          functionResponseParts.push(
            createPartFromFunctionResponse(callId, toolName, errorPayload),
          );
        }
      }

      contents.push({
        role: 'user',
        parts: functionResponseParts,
      });
    }

    if (!finalResponse && iterations >= MAX_ITERATIONS) {
      throwIfAborted(signal);
      stoppedReason = 'max_iterations_reached';
      currentOperation = 'synthesizeResponse';
      onOperation?.(currentOperation);
      const synthesisResponse = await callGeminiWithRetry(
        () =>
          ai.models.generateContent({
            model: env.GEMINI_MODEL,
            contents: [
              ...contents,
              {
                role: 'user',
                parts: [
                  {
                    text: `Tool iteration limit (${MAX_ITERATIONS}) reached. Provide the best safe, grounded response in ${LANGUAGE_NAMES[language] || 'English'} using only the observations gathered so far, and clearly mention any missing information.`,
                  },
                ],
              },
            ],
            config: {
              abortSignal: signal,
              systemInstruction,
              temperature: 0.3,
              toolConfig: {
                functionCallingConfig: {
                  mode: FunctionCallingConfigMode.NONE,
                },
              },
            },
          }),
        signal,
        effectiveRetryOptions,
      );
      finalResponse = synthesisResponse?.text?.trim() || '';
    }
  } catch (error) {
    if (isAbortError(error, signal)) {
      throw createAbortError(signal);
    }
    throw sanitizeGeminiError(error, currentOperation);
  }

  if (!finalResponse) {
    finalResponse =
      'I could not generate a complete response right now. Please try rephrasing your question or consult your local Krishi Vigyan Kendra (KVK).';
    stoppedReason = 'empty_response';
  }

  return {
    answer: finalResponse,
    language,
    trace: {
      model: env.GEMINI_MODEL,
      maxIterations: MAX_ITERATIONS,
      iterationsUsed: iterations,
      stoppedReason,
      plan,
      toolCalls: toolSteps,
      errors,
      finalResponse,
    },
  };
}
