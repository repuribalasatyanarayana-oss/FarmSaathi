import { createClient } from '@supabase/supabase-js';
import { env } from '../src/config/env.js';
import {
  createUserSupabaseClient,
  SUPABASE_CLIENT_OPTIONS,
} from '../src/config/supabase.js';

const OVERALL_TIMEOUT_MS = 15_000;
const FIXTURE_CONSENT_AT = '2026-12-08T09:00:00.000Z';

function recordResult(results, name, passed) {
  results.push({ name, passed });
  console.log(`${name}: ${passed ? 'PASS' : 'FAIL'}`);
}

async function runRlsSuite(signal, results) {
  if (!env.SUPABASE_URL || !env.SUPABASE_PUBLISHABLE_KEY) {
    throw new Error('SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY must be configured.');
  }

  const browserEquivOptions = {
    auth: { ...SUPABASE_CLIENT_OPTIONS.auth },
  };

  const authClientA = createClient(env.SUPABASE_URL, env.SUPABASE_PUBLISHABLE_KEY, browserEquivOptions);
  const authClientB = createClient(env.SUPABASE_URL, env.SUPABASE_PUBLISHABLE_KEY, browserEquivOptions);
  const anonClient = createClient(env.SUPABASE_URL, env.SUPABASE_PUBLISHABLE_KEY, browserEquivOptions);

  const { data: authDataA, error: authErrA } = await authClientA.auth.signInAnonymously();
  if (authErrA || !authDataA?.session?.access_token || !authDataA?.user?.id) {
    throw new Error(`Anonymous sign-in A failed (${authErrA?.status ?? 'unknown'})`);
  }

  const { data: authDataB, error: authErrB } = await authClientB.auth.signInAnonymously();
  if (authErrB || !authDataB?.session?.access_token || !authDataB?.user?.id) {
    throw new Error(`Anonymous sign-in B failed (${authErrB?.status ?? 'unknown'})`);
  }

  const farmerAUserId = authDataA.user.id;
  const farmerAToken = authDataA.session.access_token;
  const farmerBToken = authDataB.session.access_token;

  if (farmerAUserId === authDataB.user.id) {
    throw new Error('Expected two distinct anonymous test accounts.');
  }

  const farmerAClient = createUserSupabaseClient(farmerAToken);
  const farmerBClient = createUserSupabaseClient(farmerBToken);

  let insertedCaseId = null;
  let deletedByTestF = false;
  let cleanupStatus = 'not_needed';

  try {
    // TEST A: Farmer A inserts one synthetic case
    const { data: insertData, error: insertError } = await farmerAClient
      .from('farmer_cases')
      .insert({
        user_id: farmerAUserId,
        crop: 'chilli',
        location: 'RLS-Test-Only',
        question: 'Synthetic RLS isolation test question',
        answer: 'Synthetic test answer, not agricultural advice',
        language: 'en',
        consent_at: FIXTURE_CONSENT_AT,
      })
      .select('id, user_id, crop, location, question, answer, language, consent_at, created_at')
      .single()
      .abortSignal(signal);

    const testAPassed = Boolean(
      !insertError &&
        insertData?.id &&
        insertData.user_id === farmerAUserId &&
        insertData.crop === 'chilli' &&
        insertData.location === 'RLS-Test-Only',
    );
    insertedCaseId = insertData?.id ?? null;
    recordResult(results, 'TEST A', testAPassed);

    if (!insertedCaseId) {
      for (const name of ['TEST B', 'TEST C', 'TEST D', 'TEST E', 'TEST F', 'TEST G']) {
        recordResult(results, name, false);
      }
    } else {
      // TEST B: Farmer A reads the inserted case
      const { data: readAData, error: readAError } = await farmerAClient
        .from('farmer_cases')
        .select('id, user_id, crop, location, question, answer, language, consent_at, created_at')
        .eq('id', insertedCaseId)
        .abortSignal(signal);

      const testBPassed = Boolean(
        !readAError &&
          Array.isArray(readAData) &&
          readAData.length === 1 &&
          readAData[0].id === insertedCaseId &&
          readAData[0].user_id === farmerAUserId,
      );
      recordResult(results, 'TEST B', testBPassed);

      // TEST C: Farmer B tries to read Farmer A's case by ID
      const { data: readBData, error: readBError } = await farmerBClient
        .from('farmer_cases')
        .select('id')
        .eq('id', insertedCaseId)
        .abortSignal(signal);

      const testCPassed = Boolean(!readBError && Array.isArray(readBData) && readBData.length === 0);
      recordResult(results, 'TEST C', testCPassed);

      // TEST D: Farmer B tries to insert a case using Farmer A's user_id
      const { data: crossInsertData, error: crossInsertError } = await farmerBClient
        .from('farmer_cases')
        .insert({
          user_id: farmerAUserId,
          crop: 'chilli',
          location: 'RLS-Test-Only',
          question: 'Synthetic cross-user insert probe',
          answer: 'Synthetic answer, should be blocked by RLS',
          language: 'en',
          consent_at: FIXTURE_CONSENT_AT,
        })
        .select('id')
        .abortSignal(signal);

      const testDPassed = Boolean(crossInsertError && !crossInsertData);
      recordResult(results, 'TEST D', testDPassed);

      // TEST E: Farmer B tries to delete Farmer A's case
      const { data: crossDeleteData, error: crossDeleteError } = await farmerBClient
        .from('farmer_cases')
        .delete()
        .eq('id', insertedCaseId)
        .select('id')
        .abortSignal(signal);

      const testEPassed = Boolean(
        !crossDeleteError && Array.isArray(crossDeleteData) && crossDeleteData.length === 0,
      );
      recordResult(results, 'TEST E', testEPassed);

      // TEST F: Farmer A deletes their own case
      const { data: ownDeleteData, error: ownDeleteError } = await farmerAClient
        .from('farmer_cases')
        .delete()
        .eq('id', insertedCaseId)
        .select('id')
        .abortSignal(signal);

      const testFPassed = Boolean(
        !ownDeleteError &&
          Array.isArray(ownDeleteData) &&
          ownDeleteData.length === 1 &&
          ownDeleteData[0].id === insertedCaseId,
      );
      if (testFPassed) {
        deletedByTestF = true;
        cleanupStatus = 'deleted_by_test_f';
      }
      recordResult(results, 'TEST F', testFPassed);

      // TEST G: Farmer A verifies the test case no longer exists
      const { data: verifyDeletedData, error: verifyDeletedError } = await farmerAClient
        .from('farmer_cases')
        .select('id')
        .eq('id', insertedCaseId)
        .abortSignal(signal);

      const testGPassed = Boolean(
        !verifyDeletedError && Array.isArray(verifyDeletedData) && verifyDeletedData.length === 0,
      );
      recordResult(results, 'TEST G', testGPassed);
    }

    // TEST H: Unauthenticated client using only publishable key attempts to read farmer_cases
    const { data: anonData, error: anonError, status: anonStatus } = await anonClient
      .from('farmer_cases')
      .select('id')
      .limit(1)
      .abortSignal(signal);

    const testHPassed = Boolean(anonError && !anonData && (anonStatus === 401 || anonStatus === 403));
    recordResult(results, 'TEST H', testHPassed);
  } finally {
    if (insertedCaseId && !deletedByTestF) {
      try {
        const { error: cleanupError } = await farmerAClient
          .from('farmer_cases')
          .delete()
          .eq('id', insertedCaseId)
          .select('id');

        cleanupStatus = cleanupError
          ? `failed (code=${cleanupError.code || 'unknown'})`
          : 'deleted_in_finally';
      } catch {
        cleanupStatus = 'failed (exception)';
      }
    }

    console.log(`CLEANUP: ${cleanupStatus}`);
    console.log(
      'NOTE: Two synthetic anonymous test accounts were created via signInAnonymously() and remain in Supabase Auth -> Users.',
    );
  }
}

async function main() {
  const controller = new AbortController();
  const results = [];
  let timeoutId;

  const timeoutPromise = new Promise((_resolve, reject) => {
    timeoutId = setTimeout(() => {
      controller.abort(new DOMException('RLS test suite timed out after 15s', 'AbortError'));
      reject(new Error('Overall 15-second timeout exceeded.'));
    }, OVERALL_TIMEOUT_MS);
  });

  try {
    await Promise.race([runRlsSuite(controller.signal, results), timeoutPromise]);
  } catch (error) {
    console.error(`RLS_SUITE_ERROR: ${error?.message || 'Unexpected test error.'}`);
    process.exitCode = 1;
  } finally {
    clearTimeout(timeoutId);
  }

  const passedCount = results.filter((r) => r.passed).length;
  if (results.length !== 8 || passedCount !== 8) {
    process.exitCode = 1;
  }
}

main();
