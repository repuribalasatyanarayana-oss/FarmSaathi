import { GoogleGenAI } from '@google/genai';
import { env } from '../src/config/env.js';

const MODEL = 'gemini-3.5-flash-lite';
const TEST_PROMPT = 'Reply with: FarmSaathi Gemini connection successful.';

const NETWORK_ERROR_CODES = new Set([
  'ENOTFOUND',
  'ECONNREFUSED',
  'ECONNRESET',
  'ETIMEDOUT',
  'EAI_AGAIN',
  'UND_ERR_CONNECT_TIMEOUT',
]);

function classifyGeminiError(error) {
  const status = typeof error?.status === 'number' ? error.status : undefined;
  const rawMessage = typeof error?.message === 'string' ? error.message.toLowerCase() : '';
  const code = error?.code || error?.cause?.code;

  if (
    status === 401 ||
    status === 403 ||
    rawMessage.includes('api_key_invalid') ||
    rawMessage.includes('api key not valid') ||
    rawMessage.includes('unauthenticated') ||
    rawMessage.includes('permission_denied')
  ) {
    return 'Invalid or unauthorized Gemini API key.';
  }

  if (
    status === 429 ||
    rawMessage.includes('resource_exhausted') ||
    rawMessage.includes('quota') ||
    rawMessage.includes('rate limit')
  ) {
    return 'Gemini API quota exceeded or rate limit reached.';
  }

  if (
    status === 404 ||
    rawMessage.includes('not_found') ||
    rawMessage.includes('is not found') ||
    rawMessage.includes('not supported') ||
    rawMessage.includes('unsupported')
  ) {
    return `Model "${MODEL}" is unsupported or unavailable for this API key.`;
  }

  if (
    (code && NETWORK_ERROR_CODES.has(code)) ||
    rawMessage.includes('fetch failed') ||
    rawMessage.includes('network')
  ) {
    return 'Network error while reaching the Gemini API.';
  }

  return status
    ? `Gemini API request failed with status ${status}.`
    : 'Unexpected error while connecting to the Gemini API.';
}

async function main() {
  if (!env.GEMINI_API_KEY) {
    console.error('Gemini API connection failed: GEMINI_API_KEY is not set in backend/.env.');
    process.exitCode = 1;
    return;
  }

  const ai = new GoogleGenAI({ apiKey: env.GEMINI_API_KEY });

  try {
    const response = await ai.models.generateContent({
      model: MODEL,
      contents: TEST_PROMPT,
    });

    const text = response?.text?.trim();
    if (!text) {
      console.error('Gemini API connection failed: Received an empty response from the model.');
      process.exitCode = 1;
      return;
    }

    console.log('Gemini API connection succeeded.');
    console.log(`Model response: ${text}`);
  } catch (error) {
    console.error(`Gemini API connection failed: ${classifyGeminiError(error)}`);
    process.exitCode = 1;
  }
}

main();
