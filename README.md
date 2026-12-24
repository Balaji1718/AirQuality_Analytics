# Air Quality Analytics

Air Quality Analytics is a React dashboard and Express backend for exploring
air-quality measurements, provider data, health status, and optional AI health
advice.

## Claims that require verification

The repository's older README language describes:

- `500+ cities`
- historical data from `2000-2025`
- hourly live updates

These claims are source-dependent and unverified until the relevant provider,
database, and scheduled-collection checks execute. They should not be presented
as current proof of coverage or freshness.

## 2026-12-24 offline baseline

- `npm --prefix client ci` - passed.
- `npm --prefix client run build` - passed.
- `npm --prefix client test -- --watchAll=false` - failed because no test files
  matched the configured patterns.
- `npm --prefix server run test:auth` - skipped for disposable MongoDB safety.
  It requires a disposable MongoDB URI and deletes `@testauth.com` records.

No live provider, database, or deployment check is claimed as passed.

## Repository hygiene notes

- `server/node_modules/` is present as tracked repository content and is
  unsuitable for a lean source checkout.
- `.github/workflows/auto-collect.yml` is broken: it references a
  `scripts/collect_data.js` file that does not exist in this repository.

These are tracked backlog items; no cleanup was performed in this docs-only
change.

## Source-backed stack

- React client in `client/`.
- Express server in `server/`.
- External air-quality provider integrations.
- Cache, scheduled collection, database modules, and server verification
  scripts.

## Setup

Install client and server dependencies separately:

```powershell
npm --prefix client ci
npm --prefix server ci
```

Build the client:

```powershell
npm --prefix client run build
```

Live provider/database setup requires separate owner approval and disposable
credentials.
