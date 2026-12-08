-- FarmSaathi Stage 3A Migration: Farmer Case-History Table
-- Purpose: Store farmer-saved Q&A advisories strictly under user-scoped Row Level Security (RLS).
--
-- DATA MINIMIZATION & CONSENT POLICY:
-- 1. Save a row ONLY after explicit, affirmative consent has been obtained from the farmer.
-- 2. The backend must supply consent_at explicitly only after receiving affirmative consent;
--    consent_at has NO database default and must NOT be automatically generated for case inserts.
-- 3. NEVER store access tokens, phone numbers, email addresses, passwords, raw Gemini prompts,
--    or complete agent execution traces in this table.
--
-- FUTURE TOOL SUPPORT (search_farmer_case_history):
-- - Backend will query this table using a per-request user-scoped Supabase client
--   (SUPABASE_PUBLISHABLE_KEY + Authorization: Bearer <access_token>), NEVER SUPABASE_SECRET_KEY.
-- - RLS enforces (select auth.uid()) = user_id automatically; user_id must NEVER be accepted
--   from the Gemini model or browser request body/query.
-- - Index (user_id, created_at desc) supports retrieving a farmer's recent cases newest-first.

create table if not exists public.farmer_cases (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  crop text null check (
    crop is null
    or crop in ('paddy', 'cotton', 'chilli', 'groundnut', 'maize')
  ),
  location text null check (
    location is null
    or (char_length(btrim(location)) >= 1 and char_length(location) <= 160)
  ),
  question text not null check (
    char_length(btrim(question)) >= 2 and char_length(question) <= 4000
  ),
  answer text not null check (
    char_length(btrim(answer)) >= 1 and char_length(answer) <= 16000
  ),
  language text not null check (language in ('en', 'hi', 'te')),
  consent_at timestamptz not null,
  created_at timestamptz not null default now()
);

-- Index for newest-first farmer case retrieval (supports search_farmer_case_history)
create index if not exists idx_farmer_cases_user_id_created_at_desc
  on public.farmer_cases (user_id, created_at desc);

-- Enable Row Level Security
alter table public.farmer_cases enable row level security;

-- Least-privilege grants: revoke public/anon access; allow only SELECT, INSERT, DELETE for authenticated
-- (Includes Supabase anonymous users, whose JWT assumes the authenticated role.)
revoke all on table public.farmer_cases from public, anon, authenticated;
grant select, insert, delete on table public.farmer_cases to authenticated;

-- RLS Policies (separate per operation, no UPDATE policy)
create policy "farmer_cases_select_own"
  on public.farmer_cases
  for select
  to authenticated
  using ((select auth.uid()) = user_id);

create policy "farmer_cases_insert_own"
  on public.farmer_cases
  for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

create policy "farmer_cases_delete_own"
  on public.farmer_cases
  for delete
  to authenticated
  using ((select auth.uid()) = user_id);

-- REGRESSION / SECURITY VERIFICATION PLAN (to execute in Stage 3B after applying migration):
-- 1. User A reads own cases: query as User A (publishable key + User A JWT) -> returns only User A rows.
-- 2. User B cannot read User A cases: query User A's case id as User B -> returns empty array [].
-- 3. Unauthenticated access rejected: query with anon role (no user JWT) -> rejected (permission denied).
-- 4. User A cannot insert for User B: insert with user_id = User B's UUID as User A -> rejected by RLS WITH CHECK (42501).
-- 5. User A deletes only own cases: delete User A's row succeeds; delete User B's row as User A affects 0 rows.
