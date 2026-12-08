import { sanitizeSupabaseError } from '../config/supabase.js';

export const FARMER_CASE_COLUMNS =
  'id, crop, location, question, answer, language, consent_at, created_at';
export const MAX_CASES_LIMIT = 20;

function throwIfAborted(signal) {
  if (signal?.aborted) {
    throw signal.reason instanceof Error && signal.reason.name === 'AbortError'
      ? signal.reason
      : new DOMException('The operation was aborted', 'AbortError');
  }
}

function assertUserContext(userClient, userId) {
  if (!userClient || typeof userClient.from !== 'function') {
    const err = new Error('User-scoped Supabase client is required.');
    err.statusCode = 503;
    throw err;
  }
  if (typeof userId !== 'string' || userId.trim().length === 0) {
    const err = new Error('Verified authenticated user ID is required.');
    err.statusCode = 401;
    throw err;
  }
}

function attachAbortSignal(queryBuilder, signal) {
  if (signal && queryBuilder && typeof queryBuilder.abortSignal === 'function') {
    return queryBuilder.abortSignal(signal);
  }
  return queryBuilder;
}

export async function saveFarmerCase({ userClient, userId, caseInput, signal }) {
  throwIfAborted(signal);
  assertUserContext(userClient, userId);

  if (caseInput?.consent !== true) {
    const err = new Error('Explicit affirmative consent is required to save a case.');
    err.statusCode = 400;
    throw err;
  }

  const consentAt = new Date().toISOString();

  const rowToInsert = {
    user_id: userId,
    crop: caseInput.crop ?? null,
    location: caseInput.location ?? null,
    question: caseInput.question,
    answer: caseInput.answer,
    language: caseInput.language,
    consent_at: consentAt,
  };

  try {
    let query = userClient
      .from('farmer_cases')
      .insert(rowToInsert)
      .select(FARMER_CASE_COLUMNS)
      .single();

    query = attachAbortSignal(query, signal);

    const { data, error } = await query;
    throwIfAborted(signal);

    if (error) {
      throw sanitizeSupabaseError(error);
    }

    return data;
  } catch (error) {
    if (error?.name === 'AbortError' || signal?.aborted) {
      throw error;
    }
    throw sanitizeSupabaseError(error);
  }
}

export async function getFarmerCases({
  userClient,
  userId,
  limit = 10,
  crop,
  signal,
}) {
  throwIfAborted(signal);
  assertUserContext(userClient, userId);

  const boundedLimit = Math.min(
    Math.max(Number.isFinite(Number(limit)) ? Math.trunc(Number(limit)) : 10, 1),
    MAX_CASES_LIMIT,
  );

  try {
    let query = userClient
      .from('farmer_cases')
      .select(FARMER_CASE_COLUMNS)
      .eq('user_id', userId);

    if (crop) {
      query = query.eq('crop', crop);
    }

    query = query.order('created_at', { ascending: false }).limit(boundedLimit);
    query = attachAbortSignal(query, signal);

    const { data, error } = await query;
    throwIfAborted(signal);

    if (error) {
      throw sanitizeSupabaseError(error);
    }

    return Array.isArray(data) ? data : [];
  } catch (error) {
    if (error?.name === 'AbortError' || signal?.aborted) {
      throw error;
    }
    throw sanitizeSupabaseError(error);
  }
}

export async function deleteFarmerCase({ userClient, userId, caseId, signal }) {
  throwIfAborted(signal);
  assertUserContext(userClient, userId);

  try {
    let query = userClient
      .from('farmer_cases')
      .delete()
      .eq('id', caseId)
      .eq('user_id', userId)
      .select('id');

    query = attachAbortSignal(query, signal);

    const { data, error } = await query;
    throwIfAborted(signal);

    if (error) {
      throw sanitizeSupabaseError(error);
    }

    const deletedRows = Array.isArray(data) ? data : [];
    return {
      deleted: deletedRows.length > 0,
      id: deletedRows[0]?.id ?? null,
    };
  } catch (error) {
    if (error?.name === 'AbortError' || signal?.aborted) {
      throw error;
    }
    throw sanitizeSupabaseError(error);
  }
}
