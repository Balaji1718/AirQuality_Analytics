# Vercel Deployment Info — Air Quality Analytics

- **Project Name:** `airquality-analytics` (BreatheSmart / Air Quality Analytics Dashboard)
- **GitHub Repo & Branch to Deploy:** `https://github.com/Balaji1718/AirQuality_Analytics.git` — branch `main`
- **Architecture:** Full-stack monorepo (`client/` React 19 + `react-scripts` 5.0.1 SPA; `server/` Express 5.1.0 CommonJS API with Neon PostgreSQL via `pg` and MongoDB Atlas via `mongoose`). Adapted for **single Vercel project** deployment: static frontend build served from `client/build` via Vercel CDN, and backend Express app wrapped as a Vercel Serverless Function at `api/index.js`.

## Vercel Project Setup

Single Vercel project (frontend and backend deployed together so `/api/*` is same-origin with zero cross-origin cookie/CORS friction):

- **Root Directory:** `.` (repository root)
- **Framework Preset:** `Other` (configured explicitly via `vercel.json` so both `server/` and `client/` install cleanly and `api/index.js` is deployed as a Node.js Function)
- **Install Command:** `cd server && npm install --omit=dev && cd ../client && npm install`
- **Build Command:** `cd client && npm run build`
- **Output Directory:** `client/build`
- **Node.js Version:** `22.x` (repo `engines.node` requires `>=18.0.0`; verified locally on Node `v22.21.0`)

> **Note:** All values above are also declared in `vercel.json`. In Vercel Project Settings, ensure no conflicting Root Directory override is set. Because the frontend calls relative `/api/*` paths when `REACT_APP_API_BASE_URL` is unset in production (`client/src/services/api.js`), single-project deployment works out of the box on both production and preview URLs.

## Required Environment Variables

Configure these in **Vercel Dashboard → Project Settings → Environment Variables** (no secret values are included here):

| KEY | Required/Optional | Where used (frontend/backend) | Description / Format |
|---|---|---|---|
| `DATABASE_URL` | Required (for historical DB & storage) | Backend (`server/db.js`, `server/services/airQualityService.js`, `server/hierarchy.js`) | Neon PostgreSQL connection string (`postgresql://<user>:<pass>@<host>/<db>?sslmode=require`). Prefer Neon's pooled (`-pooler`) endpoint for serverless. |
| `MONGODB_URI` | Required (for auth `/api/auth/*`) | Backend (`server/config/mongodb.js`) | MongoDB Atlas SRV URI (`mongodb+srv://<user>:<pass>@<cluster>/<db>?retryWrites=true&w=majority`). If omitted, auth endpoints return HTTP `503` while air-quality endpoints remain usable. |
| `JWT_ACCESS_SECRET` | Required (for auth in production) | Backend (`server/services/authService.js`) | Random secret string (minimum 32 characters). Throws in `NODE_ENV=production` if missing. |
| `JWT_REFRESH_SECRET` | Required (for auth in production) | Backend (`server/services/authService.js`) | Random secret string (minimum 32 characters), distinct from `JWT_ACCESS_SECRET`. Throws in `NODE_ENV=production` if missing. |
| `OPENAQ_API` | Optional | Backend (`server/services/airQualityService.js`) | OpenAQ v3 base URL; defaults to `https://api.openaq.org/v3`. |
| `OPENAQ_API_KEY` | Recommended | Backend (`server/services/airQualityService.js`) | OpenAQ v3 API key sent as `X-API-Key` header. |
| `WAQI_TOKEN` | Recommended | Backend (`server/services/airQualityService.js`) | World Air Quality Index API token (falls back to `"demo"` if unset). |
| `OPENWEATHER_API_KEY` | Required (for OpenWeather & geocoding fallback) | Backend (`server/services/airQualityService.js`) | OpenWeatherMap API key used for air pollution and geocoding fallback. |
| `OPENROUTER_API_KEY` | Optional | Backend (`server/index.js` `/api/assistant`) | OpenRouter API key for AI assistant explanations. Falls back to deterministic guidance text if unset. |
| `GEMINI_API_KEY` | Optional | Backend (`server/index.js` `/api/test-gemini`) | Google Gemini API key (only referenced by `/api/test-gemini` diagnostic route). |
| `GROQ_API_KEY` | Optional (currently unused in code) | Listed in `server/.env.example` / `server/.env` | Present in env template but not referenced by current `server/*.js` code. |
| `FRONTEND_URL` | Optional | Backend (`server/index.js` CORS) | Production frontend origin (e.g., `https://<project>.vercel.app`) if accessed cross-origin. Same-origin requests and `VERCEL_URL` / `VERCEL_PROJECT_PRODUCTION_URL` are automatically allowed. |
| `ALLOWED_ORIGINS` | Optional | Backend (`server/index.js` CORS) | Comma-separated extra allowed CORS origins (e.g., custom domains). |
| `DISABLE_COLLECTION` | Optional | Backend (`server/index.js`) | Set `true` to reflect disabled collection. On Vercel, `node-cron` is already skipped because `server/index.js` is imported rather than run directly. |
| `ENABLE_MANUAL_COLLECTION` | Optional | Backend (`server/routes/airQualityRoutes.js`) | Defaults to disabled (`false`). Leave unset/`false` until admin roles in MongoDB are reviewed; `POST /api/store` returns `503` otherwise. |
| `INITIALIZE_DATABASE` | Optional | Backend (`server/index.js`) | Defaults to `false`. Only runs in `startServer()` (local CLI startup), never in Vercel serverless. |
| `REACT_APP_API_BASE_URL` | Optional | Frontend (`client/src/services/api.js`) | Leave **unset** for single-project Vercel deploys (defaults to `""`, i.e., same-origin `/api/*`). Set only if deploying frontend and backend to separate origins. |
| `REACT_APP_ENABLE_HIERARCHY_COUNTRY` | Optional | Frontend (`client/src/App.js`) | Feature flag; defaults to enabled unless set to `"false"`. |
| `REACT_APP_ENABLE_HIERARCHY_STATE` | Optional | Frontend (`client/src/App.js`) | Feature flag; defaults to enabled unless set to `"false"`. |
| `REACT_APP_ENABLE_HIERARCHY_CITY` | Optional | Frontend (`client/src/App.js`) | Feature flag; defaults to enabled unless set to `"false"`. |
| `PORT` | Not needed on Vercel | Backend (`server/index.js`) | Local dev port only (default `5001`). Vercel manages routing automatically. |

## External Services & Hardcoded URLs to Update

- **No `*.onrender.com` URLs** were found in source files (`client/src/`, `server/`), `README.md`, or `package.json`.
- **Render-specific file:** `build.sh` still references `Render.com` (left untouched; superseded by `vercel.json` for Vercel deploys).
- **Hardcoded localhost references (dev-only):**
  - `client/src/services/api.js`: falls back to `http://localhost:5001` only when `NODE_ENV !== "production"` and `REACT_APP_API_BASE_URL` is unset.
  - `client/package.json`: `"proxy": "http://localhost:5001"` (used only by local CRA dev server).
- **MongoDB Atlas Network Access:** Ensure Atlas allows connections from Vercel's dynamic egress IPs (typically `0.0.0.0/0` with strong database user credentials, or Vercel Static IPs / Secure Compute if on Pro/Enterprise).
- **Neon PostgreSQL:** Use the pooled connection string (`-pooler`) for serverless connection efficiency.
- **Custom domain / CORS:** If adding a custom domain or hosting frontend separately, add its origin to `FRONTEND_URL` or `ALLOWED_ORIGINS` in Vercel env vars.
- **No OAuth provider redirects / Supabase / Firebase configs** exist in this repo (auth is custom JWT + bcrypt backed by MongoDB).

## Serverless Blockers / Limitations Found

1. **In-process hourly cron (`node-cron`) does not run on Vercel Serverless:**
   - `server/index.js` schedules `cron.schedule('0 * * * *', ...)` only when `require.main === module`, so it is safely disabled on Vercel.
   - **Recommended host for scheduled collection:** Use a **Vercel Cron Job** (hitting a protected endpoint) or fix the existing **GitHub Actions workflow** (`.github/workflows/auto-collect.yml`). Note that `.github/workflows/auto-collect.yml` currently expects `scripts/collect_data.js`, which does not exist in this repository.
2. **In-memory caching (`node-cache` and `locationsCache`) is ephemeral per lambda instance:**
   - `server/services/airQualityService.js` (`cache`, `locationsCache`) and `server/hierarchy.js` (`hierarchyCache`) store caches in memory, and `collectionState` in `server/index.js` is process-local. Cold starts and horizontal scaling reset these values. Move to Upstash Redis / Vercel KV or Postgres only if cross-instance caching or persistent collection status is required.
3. **Serverless function execution timeout:**
   - `client/src/services/api.js` sets a `60000ms` axios timeout, while upstream calls (`axios`, OpenRouter) use `12000–15000ms` timeouts. Ensure Fluid Compute is enabled on Vercel (default on modern projects) or monitor cold-start latency on multi-provider fallback calls (`/api/hybrid-measurements`, `/api/locations`).
4. **Missing static report files referenced by routes:**
   - `GET /GLOBAL_COVERAGE_REPORT.md` and `GET /REGIONAL_COVERAGE_ANALYSIS.md` reference `.md` files that do not currently exist in `server/` (they cleanly return `404`). `server/regional_coverage.json` does exist and is included via `vercel.json` `functions["api/index.js"].includeFiles`.
5. **No local filesystem writes, SQLite, Playwright, Python, or WebSockets found:**
   - Server reads static JSON files (`countries_193.json`, `coverage_map.json`, `regional_coverage.json`) read-only at startup and writes data only to Neon PostgreSQL and MongoDB Atlas.
6. **Git hygiene note (pre-existing, untouched):**
   - `server/node_modules/` currently has `1102` tracked files in Git. Untracking them (in a dedicated cleanup PR) is recommended to keep deploys and diffs lean.
   - `server/package.json` lists `nodemon` under `dependencies` rather than `devDependencies`; harmless but can be moved later.
   - Existing working tree already contained unrelated modified/untracked files prior to this migration task; none were reverted or committed.

## Files Modified / Added

- **Added:**
  - `api/index.js` — Vercel Serverless Function entrypoint wrapping `server/index.js` (`app`) with lazy, deduplicated MongoDB connection for `/api/auth*` and `/api/store*` routes.
  - `vercel.json` — Minimal Vercel schema configuring `installCommand`, `buildCommand`, `outputDirectory`, `includeFiles` for `server/*.json`, and SPA + `/api/*` rewrites.
  - `.vercelignore` — Excludes `.agents`, `.claude`, `.github`, `artifacts`, `docs`, `server/tests`, `server/.env`, `client/build`, `node_modules`, and `*.log` from Vercel uploads.
  - `VERCEL_DEPLOYMENT_INFO.md` — This deployment manifest.
- **Modified:**
  - `server/index.js`:
    - Configured dynamic CORS allowlist (`FRONTEND_URL`, `ALLOWED_ORIGINS`, `VERCEL_URL`, `VERCEL_PROJECT_PRODUCTION_URL`, same-origin host match, and localhost dev origins in non-production).
    - Moved `app.use('/api/hierarchy', hierarchyRouter)` and report/data routes (`/GLOBAL_COVERAGE_REPORT.md`, `/REGIONAL_COVERAGE_ANALYSIS.md`, `/regional_coverage.json`) out of `startServer()` to top level so they are mounted in Vercel serverless mode.
    - Guarded local static CRA serving (`express.static` / SPA catch-all) with `if (!process.env.VERCEL && fs.existsSync(buildPath))`.
  - `server/config/mongodb.js`:
    - Made `connectMongoDB()` serverless-safe by reusing active connections and deduplicating concurrent in-flight connection promises, attaching connection listeners only once, and tuning `maxPoolSize` (`5` on Vercel, `10` local) and `serverSelectionTimeoutMS` (`8000` on Vercel, `15000` local).
  - `server/db.js`:
    - Tuned PostgreSQL `Pool` `max` to `5` on Vercel (`20` local) to avoid exhausting Neon connections across concurrent serverless instances.
  - `.gitignore`:
    - Explicitly added `.env.local` and `.vercel/`.

## Build & Test Verification Result

- **Node / npm version:** Node `v22.21.0`, npm `10.9.4`
- **Syntax checks (`node --check` on `api/index.js`, `server/index.js`, `server/config/mongodb.js`, `server/db.js`):** PASS
- **`vercel.json` JSON validation:** PASS
- **Serverless entrypoint smoke test (`api/index.js` with `VERCEL=1`, `NODE_ENV=production`, `AQI_DISPOSABLE_TESTS=true`):** PASS
  - `GET /api/collection-status` → `200`, `scheduled=false`, `status=Not verified`
  - `GET /api/hierarchy/countries` → `200`
  - `GET /regional_coverage.json` → `200`
  - `GET /api/auth/me` (no token) → `401`
  - `GET /api/countries` with disallowed `Origin: https://evil.example` → no `Access-Control-Allow-Origin` header
  - `GET /api/countries` with same-origin `Origin` → echoed `Access-Control-Allow-Origin`
- **Server offline trust regression tests (`cd server && npm run test:trust`):** PASS — `31/31` tests passed (`measurementTrust`, `trustHttp`, `authOffline`, `disposableEnvironment`).
- **Client production build (`cd client && CI=true npm run build`):** PASS — compiled successfully (`217.37 kB` gzip JS, `5.07 kB` gzip CSS). Non-fatal warnings: outdated `baseline-browser-mapping` / `caniuse-lite` metadata.
- **Client tests (`cd client && CI=true npm test -- --watchAll=false`):** PASS — `4/4` test suites, `13/13` tests passed.
- **Not run (requires live/disposable DBs):** `server` `npm run test:auth` and `npm run test:local` were not executed; offline auth/HTTP boundary tests ran as part of `npm run test:trust`.
- **Not tested:** Actual Vercel cloud build/deployment (per instructions, no git commit, git push, or production deploy was performed).
