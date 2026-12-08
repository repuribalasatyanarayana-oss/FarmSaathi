import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createClient } from '@supabase/supabase-js';
import app from '../src/app.js';
import { env } from '../src/config/env.js';
import { SUPABASE_CLIENT_OPTIONS } from '../src/config/supabase.js';

const shouldRunLive = process.env.RUN_LIVE_TESTS === '1';

describe('Optional live Gemini + Open-Meteo + Supabase Case History integration', { skip: !shouldRunLive }, () => {
  it('runs a real authenticated agent query, saves synthetic case with consent, recalls via history tool, and cleans up', async () => {
    if (!env.SUPABASE_URL || !env.SUPABASE_PUBLISHABLE_KEY || !env.GEMINI_API_KEY) {
      throw new Error('SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, and GEMINI_API_KEY are required for live tests.');
    }

    const browserEquivClient = createClient(env.SUPABASE_URL, env.SUPABASE_PUBLISHABLE_KEY, {
      auth: { ...SUPABASE_CLIENT_OPTIONS.auth },
    });
    const { data: authData, error: authError } = await browserEquivClient.auth.signInAnonymously();
    assert.equal(authError, null);
    const accessToken = authData?.session?.access_token;
    assert.ok(accessToken);

    const server = app.listen(0);
    await new Promise((resolve) => server.once('listening', resolve));
    const { port } = server.address();
    const baseUrl = `http://127.0.0.1:${port}`;
    let createdCaseId = null;

    try {
      // 1. Save synthetic case via POST /api/cases with explicit consent
      const saveRes = await fetch(`${baseUrl}/api/cases`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({
          crop: 'paddy',
          location: 'Warangal',
          question: 'Synthetic live integration test question for paddy AWD.',
          answer: 'Synthetic live integration answer citing ICAR-IIRR.',
          language: 'en',
          consent: true,
        }),
      });
      assert.equal(saveRes.status, 201);
      const saveJson = await saveRes.json();
      createdCaseId = saveJson.case?.id;
      assert.ok(createdCaseId);

      // 2. Ask agent to recall previous case via POST /api/agent/query
      const agentRes = await fetch(`${baseUrl}/api/agent/query`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({
          question: 'Please recall and summarize my previous paddy farming case.',
          language: 'en',
        }),
      });
      assert.equal(agentRes.status, 200);
      const agentJson = await agentRes.json();
      assert.equal(agentJson.status, 'ok');
      assert.ok(
        agentJson.trace.toolCalls.some((t) => t.toolName === 'search_farmer_case_history' && t.status === 'success'),
      );
    } finally {
      if (createdCaseId) {
        await fetch(`${baseUrl}/api/cases/${createdCaseId}`, {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${accessToken}` },
        });
      }
      await new Promise((resolve) => server.close(resolve));
    }
  });
});
