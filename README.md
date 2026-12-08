# FarmSaathi – Your Intelligent Farming Companion

**FarmSaathi** is a multilingual agricultural advisory web application designed to help smallholder farmers—with a regional focus on **Andhra Pradesh and Telangana** (Paddy/Rice, Cotton, Chilli, Groundnut, and Maize)—access weather-aware, extension-backed crop guidance in **English**, **Hindi (हिन्दी)**, and **Telugu (తెలుగు)**.

## Problem Statement & Target Users

Farmers often face fragmented weather data, language barriers, and unverified advice when dealing with irrigation scheduling, pest symptoms, or sudden rain alerts. FarmSaathi brings together localized agricultural extension guidance, live hyperlocal forecasts, multimodal crop photo observations, and voice accessibility inside a single trustworthy workspace designed for farmers, field coordinators, and Krishi Vigyan Kendra / Rythu support workflows.

## Key Features

- **Multilingual UI & Advisory Support:** Full English, Hindi (`हिन्दी`), and Telugu (`తెలుగు`) interface powered by `i18next` with persistent language selection and `<html lang>` updates, plus light (default warm ivory) and dark (forest green) themes.
- **Gemini Agricultural Assistant with Execution Trace:** Structured planning and bounded tool calling via `@google/genai`, showing an explicit step-by-step action plan and tool observations (`ExecutionTrace`) alongside Safe Markdown output.
- **Weather Intelligence:** Location geocoding and 1-to-7-day weather forecasts (temperature, rainfall, rain probability, humidity, wind) via Open-Meteo.
- **Curated Agricultural Knowledge Base:** Local multilingual extension dataset covering Paddy, Cotton, Chilli, Groundnut, Maize, and spray/irrigation weather safety with direct institutional citations.
- **Multimodal Crop Image Analysis & Direct Camera Capture:** Gallery upload (JPEG, PNG, WebP) and live rear-camera capture on supported devices, client-side resize/compression (max 1024px, <= 300 KB binary / <= 440,000 base64 chars), and single-pass multimodal analysis with retry/timeout safeguards.
- **Voice Input & Voice Playback:**
  - Browser SpeechRecognition (`en-IN`, `hi-IN`, `te-IN`) for both **spoken farming questions** and **spoken village/district locations**.
  - Browser SpeechSynthesis **Listen to advice** / **Stop audio** playback with Markdown cleanup, chunking, locale-matched voice preference, and no cross-language English voice fallback on Telugu/Hindi advisories.
- **Consent-Based Farmer Case History:** Explicit opt-in saving (`consent: true`), viewing, and deletion of past farming advisories per authenticated session.

## System Architecture

FarmSaathi uses a **single-agent** backend architecture paired with a React SPA frontend:

- **Frontend:** React 19, Vite 8, `i18next` / `react-i18next`, `react-markdown` (`SafeMarkdown` restricting links to `http:` / `https:`), `@supabase/supabase-js` anonymous authentication.
- **Backend:** Node.js, Express 4, Helmet, CORS origin allowlisting, `express-rate-limit`, Zod request/env/tool validation, `@google/genai`, `@supabase/supabase-js`.
- **External Services (Backend Only except Supabase Browser Auth):**
  - **Google Gemini API** (`@google/genai`) for planning and grounded response synthesis.
  - **Open-Meteo API** (`weather` forecast + geocoding endpoints) for live weather intelligence.
  - **Supabase** for anonymous user JWTs (`auth.signInAnonymously()`) and RLS-protected PostgreSQL persistence (`public.farmer_cases`).

## Agent Workflow & Tools

When a user submits a request to `POST /api/agent/query`, the backend executes a bounded single-agent loop in `backend/src/services/geminiAgent.js`:

1. **Action Plan (`generateActionPlan`):** Generates a short, structured JSON plan and, when an image is attached, performs single-pass visual observation on the crop photo so subsequent tool-calling steps do not repeatedly resend binary image data.
2. **Bounded Tool Execution (`runFarmingAgent`):** Gemini calls registered tools validated by Zod in `backend/src/tools/registry.js` (with bounded iterations and transient retry/timeout handling):
   - `get_weather_intelligence` — Geocodes a village/town/district via Open-Meteo and fetches 1–7 day weather conditions for irrigation and spray timing.
   - `search_agricultural_knowledge` — Searches `backend/src/data/agriculturalKnowledge.json` using multilingual keywords, crop, and topic filters and returns curated guidance plus authoritative source links.
   - `search_farmer_case_history` — Reads only the authenticated farmer’s own previously saved cases from Supabase (`farmer_cases`) when explicitly asked to refer to or compare past cases.
3. **Final Answer & Trace:** Returns `{ status: "ok", answer, language, trace }` containing the localized guidance and structured tool execution trace.

## Authentication, Consent & Row Level Security (RLS)

- **Anonymous Session Auth:** The frontend initializes an anonymous Supabase session (`supabase.auth.signInAnonymously()`) and attaches `Authorization: Bearer <access_token>` to `/api/agent/query` and `/api/cases/*` requests.
- **Backend Verification:** `backend/src/middleware/auth.js` verifies the bearer JWT with Supabase and attaches `req.user` and `req.accessToken`.
- **Per-User RLS Scoping:** Case-history reads and writes (`backend/src/services/caseHistoryService.js` and `search_farmer_case_history`) construct a **per-request user-scoped Supabase client** using `SUPABASE_PUBLISHABLE_KEY` + the caller’s bearer JWT—never bypassing RLS with `SUPABASE_SECRET_KEY`.
- **Database Policy (`supabase/migrations/20261208142000_create_farmer_cases.sql`):**
  - Enforces `(select auth.uid()) = user_id` on `SELECT`, `INSERT`, and `DELETE` for the `authenticated` role (no `UPDATE` policy; `anon` and `public` access revoked).
  - Never trusts `user_id` or `consent_at` from browser input or model output.
  - Requires explicit affirmative consent (`consent: true`) before inserting `consent_at` timestamp; stores no tokens, emails, phone numbers, raw prompts, or traces.

## Project Folder Structure

```text
FarmSaathi/
├── backend/
│   ├── scripts/
│   │   ├── test-gemini.js                 # Live Gemini API connectivity verification
│   │   └── test-supabase-rls.js           # Live Supabase two-user RLS isolation check
│   ├── src/
│   │   ├── config/
│   │   │   ├── env.js                     # CWD-independent dotenv loading & Zod env validation
│   │   │   └── supabase.js                # Admin & user-scoped Supabase clients + log sanitization
│   │   ├── data/
│   │   │   └── agriculturalKnowledge.json # Curated AP/Telangana extension guidance + sources
│   │   ├── middleware/
│   │   │   └── auth.js                    # Bearer JWT verification middleware
│   │   ├── routes/
│   │   │   ├── agentRoutes.js             # POST /api/agent/query (timeouts + client abort handling)
│   │   │   └── caseRoutes.js              # GET/POST/DELETE /api/cases (IP + user rate limits)
│   │   ├── schemas/
│   │   │   └── agentSchemas.js            # Zod schemas for queries, images, tools, and cases
│   │   ├── services/
│   │   │   ├── caseHistoryService.js      # User-scoped RLS CRUD for farmer_cases
│   │   │   └── geminiAgent.js             # Action planner, retry logic, and tool-calling loop
│   │   ├── tools/
│   │   │   ├── caseHistoryTool.js         # search_farmer_case_history implementation
│   │   │   ├── knowledgeTool.js           # search_agricultural_knowledge implementation
│   │   │   ├── registry.js                # Tool declarations & Zod argument validation
│   │   │   └── weatherTool.js             # Open-Meteo geocoding & forecast tool
│   │   ├── app.js                         # Helmet, CORS, rate limiters, routes, error sanitization
│   │   └── server.js                      # HTTP server startup & graceful shutdown
│   ├── tests/
│   │   ├── agent.test.js                  # Agent, security, timeout & retry unit tests (mocked)
│   │   ├── cases.test.js                  # Case routes & RLS/consent unit tests (mocked)
│   │   ├── live.integration.test.js       # Optional live Gemini + Open-Meteo test (RUN_LIVE_TESTS=1)
│   │   └── supabase.test.js               # Supabase env & client configuration tests
│   ├── .env.example
│   └── package.json
├── frontend/
│   ├── public/
│   │   └── favicon.svg
│   ├── src/
│   │   ├── components/
│   │   │   ├── AgentAssistant.jsx         # Query form, camera/image upload, voice I/O, guidance view
│   │   │   ├── ExecutionTrace.jsx         # Plan and tool-call execution trace viewer
│   │   │   ├── FarmerCaseHistory.jsx      # Saved farmer cases list & delete workflow
│   │   │   ├── FieldArtwork.jsx           # FarmSaathi emblem and botanical illustrations
│   │   │   ├── FieldIcons.jsx             # UI SVG icons (camera, gallery, mic, audio)
│   │   │   ├── SafeMarkdown.jsx           # Safe Markdown renderer restricting links to http/https
│   │   │   └── SaveAdviceSection.jsx      # Explicit-consent save prompt for advisories
│   │   ├── services/
│   │   │   ├── agentApi.js                # Agent POST helper (45s text / 70s image timeout)
│   │   │   ├── apiBase.js                 # Optional VITE_API_BASE_URL prefix helper
│   │   │   ├── apiRequest.js              # Abort-aware auth token & HTTP JSON helper
│   │   │   ├── caseApi.js                 # Case history CRUD API client
│   │   │   └── supabaseClient.js          # Browser anonymous auth session manager
│   │   ├── utils/
│   │   │   ├── cameraUtils.js             # Rear camera capture & stream lifecycle helpers
│   │   │   ├── caseHelpers.js             # Crop detection & localized API error mapping
│   │   │   ├── imageUtils.js              # Image validation, scaling (<=1024px) & compression
│   │   │   └── speechUtils.js             # Speech locale mapping, cleanup, chunking, voice matching
│   │   ├── App.css
│   │   ├── App.jsx                        # Header, theme toggle, language selector, layout
│   │   ├── i18n.js                        # English, Hindi, and Telugu translations
│   │   ├── index.css
│   │   └── main.jsx
│   ├── tests/
│   │   ├── agentAssistantLifecycle.test.js
│   │   ├── apiRequestAuth.test.js
│   │   ├── caseHistoryUi.test.js
│   │   ├── locationVoiceAndCamera.test.js
│   │   ├── multimodalHelpers.test.js
│   │   └── voiceOutputNative.test.js
│   ├── .env.example
│   ├── .gitignore
│   ├── .oxlintrc.json
│   ├── index.html
│   ├── package.json
│   └── vite.config.js                     # Dev (5173) & preview (4173) /api proxy to backend (5000)
├── supabase/
│   └── migrations/
│       └── 20261208142000_create_farmer_cases.sql
├── .gitignore
├── package.json
└── README.md
```

## Prerequisites & Local Installation

- **Node.js:** v20+ recommended (verified with Node v24.19.0) and **npm**
- **Google Gemini API key** (backend only)
- **Supabase project** with **Anonymous Sign-Ins enabled** (for user authentication and saving case history)

Install root, backend, and frontend dependencies:

```bash
npm run install:all
```

## Environment Variables Setup

Create local `.env` files from the provided templates (`.env` files are gitignored and must never be committed):

```bash
cp backend/.env.example backend/.env
cp frontend/.env.example frontend/.env
```

### Backend (`backend/.env` from `backend/.env.example`)

| Variable | Default / Placeholder | Description |
| --- | --- | --- |
| `PORT` | `5000` | Express server port |
| `NODE_ENV` | `development` | Set to `production` in deployed environments |
| `FRONTEND_URL` | `http://localhost:5173,http://localhost:4173` | Comma-separated CORS allowed origin(s); set to deployed frontend origin(s) in production |
| `TRUST_PROXY` | `false` | Reverse proxy setting (`false`, hop count `1`–`10`, IP/CIDR, or preset; never `true`) |
| `AGENT_RATE_LIMIT_WINDOW_MS` | `900000` | Rate-limit window in ms (15 minutes) for `POST /api/agent/query` |
| `AGENT_RATE_LIMIT_MAX` | Optional (`60` dev / `20` prod) | Max requests per window per IP for `POST /api/agent/query` |
| `AGENT_TIMEOUT_MS` | `40000` | Backend timeout (`1000`–`120000` ms) for text agent queries |
| `IMAGE_AGENT_TIMEOUT_MS` | `60000` | Backend timeout (`1000`–`120000` ms) for image-attached queries |
| `GEMINI_API_KEY` | `your_gemini_api_key_here` | **Backend only** Gemini API key (`@google/genai`) |
| `GEMINI_MODEL` | `gemini-3.5-flash-lite` | Gemini model identifier |
| `SUPABASE_URL` | `your_supabase_project_url_here` | Supabase project URL (`http`/`https`; required together with both Supabase keys if enabled) |
| `SUPABASE_SECRET_KEY` | `your_supabase_secret_key_here` | **Backend only** Supabase service/secret key |
| `SUPABASE_PUBLISHABLE_KEY` | `your_supabase_publishable_key_here` | Supabase publishable key used for user-scoped RLS clients |
| `OPEN_METEO_BASE_URL` | `https://api.open-meteo.com/v1` | Open-Meteo weather forecast API base URL |
| `OPEN_METEO_GEOCODING_URL` | `https://geocoding-api.open-meteo.com/v1` | Open-Meteo geocoding API base URL |

### Frontend (`frontend/.env` from `frontend/.env.example`)

| Variable | Description |
| --- | --- |
| `VITE_API_BASE_URL` | Leave empty during local dev/preview to use Vite’s `/api` proxy (`localhost:5173`/`4173` → `localhost:5000`). Set to your deployed backend origin when hosting separately. |
| `VITE_SUPABASE_URL` | Public Supabase project URL for browser anonymous sign-in |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Public Supabase publishable key (**never** place `SUPABASE_SECRET_KEY` or `GEMINI_API_KEY` in `frontend/`) |

## Available Scripts

Run from the repository root:

- `npm run dev` — Start both backend (`5000`) and frontend (`5173`) concurrently
- `npm run dev:backend` — Start only the backend in watch mode
- `npm run dev:frontend` — Start only the Vite dev server
- `npm run start` — Start backend (`start`) and frontend Vite preview (`4173`)
- `npm run build` — Build `frontend/dist` production bundle
- `npm run lint` — Run `oxlint` across `frontend/`
- `npm --prefix frontend test` — Run mocked frontend test suites (`node --test tests/*.test.js`)
- `npm --prefix backend test` — Run mocked backend unit/integration tests (`node --test tests/*.test.js`)
- `npm --prefix backend run test:gemini` — Check live Gemini API connectivity using `backend/.env`
- `npm --prefix backend run test:supabase-rls` — Verify live Supabase two-user RLS isolation
- `RUN_LIVE_TESTS=1 npm --prefix backend test` (PowerShell: `$env:RUN_LIVE_TESTS='1'; npm --prefix backend test`) — Include live external API integration tests

## Supabase Migration & RLS Verification

1. Apply [`supabase/migrations/20261208142000_create_farmer_cases.sql`](supabase/migrations/20261208142000_create_farmer_cases.sql) to your Supabase PostgreSQL database (via Supabase SQL Editor or Supabase CLI).
2. Ensure **Anonymous Sign-Ins** are enabled in your Supabase Authentication provider settings.
3. Configure `SUPABASE_URL`, `SUPABASE_SECRET_KEY`, and `SUPABASE_PUBLISHABLE_KEY` in `backend/.env`, plus `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` in `frontend/.env`.
4. Run the live two-user isolation check to confirm User A and User B cannot read, insert for, or delete each other’s rows and unauthenticated requests are denied:

   ```bash
   npm --prefix backend run test:supabase-rls
   ```

## API Endpoints

- `GET /api/health` — Public backend status check
- `POST /api/agent/query` — Authenticated (`Authorization: Bearer <access_token>`) and rate-limited agricultural agent endpoint accepting `{ question, language: "en" | "hi" | "te", location?, image? }`
- `GET /api/cases`, `POST /api/cases`, `DELETE /api/cases/:id` — Authenticated, RLS-scoped farmer case-history endpoints with both IP and per-user rate limits (uses `express-rate-limit` in-memory store; multi-instance production deployments should back it with a shared external store such as Redis)

## Deployment Notes

- **`FRONTEND_URL` (Backend CORS):** Set `FRONTEND_URL` to a comma-separated list of your exact deployed frontend HTTPS origin(s) so production requests are not blocked by CORS or left at the localhost development default.
- **`VITE_API_BASE_URL` (Frontend Build-Time Origin):** When the frontend static bundle and Express backend are deployed on different domains, set `VITE_API_BASE_URL` to your deployed backend base URL before running `npm run build`.
- **`NODE_ENV` & `TRUST_PROXY`:** Set `NODE_ENV=production` to suppress verbose internal error details in HTTP 500 responses, and set `TRUST_PROXY=1` (or your reverse-proxy hop count/trusted CIDR) behind a reverse proxy so IP rate limiting reads client IPs safely without allowing `X-Forwarded-For` spoofing.

## Safety Limitations & Disclaimer

- **Advisory Notice:** All guidance generated by FarmSaathi is **informational only** and is **not** a definitive laboratory plant disease diagnosis or chemical pesticide prescription. Crop symptoms and weather microclimates vary locally; farmers should consult their nearest **Krishi Vigyan Kendra (KVK)**, **Rythu Bharosa Kendra (AP)**, **Rythu Vedika (Telangana)**, or **Mandal Agriculture Officer** before applying chemical treatments or sprays.
- **Voice Input & Output Limitations:** Speech recognition and browser `SpeechSynthesis` playback depend on user microphone permissions, browser Web Speech API support, and voice packs available on the farmer’s device. Written guidance and citations always remain visible if audio hardware or voices are unavailable.

## Agricultural Knowledge Sources & Acknowledgements

Curated regional recommendations in [`backend/src/data/agriculturalKnowledge.json`](backend/src/data/agriculturalKnowledge.json) cite and link to publications from the following Indian agricultural research and meteorological institutions:

- **ICAR-Indian Institute of Rice Research (ICAR-IIRR), Hyderabad**
- **Professor Jayashankar Telangana Agricultural University (PJTAU)**
- **ICAR-Central Institute for Cotton Research (ICAR-CICR)**
- **Acharya N.G. Ranga Agricultural University (ANGRAU)**
- **ICAR-Indian Institute of Horticultural Research (ICAR-IIHR)**
- **ICAR-Indian Institute of Groundnut Research (ICAR-IIGR)**
- **ICAR-Indian Institute of Maize Research (ICAR-IIMR)**
- **India Meteorological Department (IMD) – Agrometeorological Services**
