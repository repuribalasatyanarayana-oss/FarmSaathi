import { authorizedJsonRequest } from './apiRequest.js';
import { getAccessToken } from './supabaseClient.js';

export const TEXT_REQUEST_TIMEOUT_MS = 45_000;
export const IMAGE_REQUEST_TIMEOUT_MS = 70_000;

export function getAgentRequestTimeoutMs(hasImage) {
  return hasImage ? IMAGE_REQUEST_TIMEOUT_MS : TEXT_REQUEST_TIMEOUT_MS;
}

export async function queryFarmingAgent({
  question,
  language,
  location,
  image,
  signal,
  tokenProvider = getAccessToken,
}) {
  const body = {
    question,
    language,
    location: location?.trim() || undefined,
  };

  if (image?.data && image?.mimeType) {
    body.image = {
      mimeType: image.mimeType,
      data: image.data,
    };
  }

  return authorizedJsonRequest('/api/agent/query', {
    method: 'POST',
    body,
    signal,
    requireAuth: true,
    tokenProvider,
  });
}
