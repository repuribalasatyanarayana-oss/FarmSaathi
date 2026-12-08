import { getFarmerCases } from '../services/caseHistoryService.js';

export async function runCaseHistoryTool(
  { limit, crop },
  { signal, userContext, caseFetcher = getFarmerCases } = {},
) {
  if (signal?.aborted) {
    throw signal.reason instanceof Error && signal.reason.name === 'AbortError'
      ? signal.reason
      : new DOMException('The operation was aborted', 'AbortError');
  }

  if (!userContext?.userClient || !userContext?.userId) {
    return {
      found: false,
      count: 0,
      cases: [],
      message:
        'Farmer case history is unavailable because no user-scoped database session is configured.',
    };
  }

  const cases = await caseFetcher({
    userClient: userContext.userClient,
    userId: userContext.userId,
    limit,
    crop,
    signal,
  });

  if (!cases || cases.length === 0) {
    return {
      found: false,
      count: 0,
      cases: [],
      message: 'No saved previous farming cases were found for this farmer.',
    };
  }

  return {
    found: true,
    count: cases.length,
    cases: cases.map((item) => ({
      id: item.id,
      crop: item.crop,
      location: item.location,
      question: item.question,
      answer: item.answer,
      language: item.language,
      createdAt: item.created_at,
    })),
    note: 'Historical cases are past advisories only and may not apply if current weather, crop stage, or field conditions have changed.',
  };
}
