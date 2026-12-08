import { authorizedJsonRequest } from './apiRequest.js';
import { getAccessToken } from './supabaseClient.js';

export async function getFarmerCases({
  limit = 10,
  signal,
  tokenProvider = getAccessToken,
} = {}) {
  const safeLimit = Math.min(Math.max(Number(limit) || 10, 1), 20);
  const payload = await authorizedJsonRequest(`/api/cases?limit=${safeLimit}`, {
    method: 'GET',
    signal,
    requireAuth: true,
    tokenProvider,
  });

  return Array.isArray(payload?.cases) ? payload.cases : [];
}

export async function saveFarmerCase({
  crop,
  location,
  question,
  answer,
  language,
  consent,
  signal,
  tokenProvider = getAccessToken,
}) {
  if (consent !== true) {
    throw new Error('Explicit consent is required before saving a case.');
  }

  const trimmedLocation = typeof location === 'string' ? location.trim() : '';

  const payload = await authorizedJsonRequest('/api/cases', {
    method: 'POST',
    body: {
      crop: crop || null,
      location: trimmedLocation || null,
      question,
      answer,
      language,
      consent: true,
    },
    signal,
    requireAuth: true,
    tokenProvider,
  });

  return payload?.case ?? null;
}

export async function deleteFarmerCase({
  caseId,
  signal,
  tokenProvider = getAccessToken,
}) {
  if (!caseId || typeof caseId !== 'string') {
    throw new Error('Case ID is required.');
  }

  return authorizedJsonRequest(`/api/cases/${encodeURIComponent(caseId)}`, {
    method: 'DELETE',
    signal,
    requireAuth: true,
    tokenProvider,
  });
}
