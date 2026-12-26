---
name: verify-lunaria
description: >-
  Launch an isolated Lunaria stack (disposable PostgreSQL, NestJS API, Next.js web app,
  and headless Chromium/Edge via CDP), drive real user journeys, capture ARIA/screenshot/DB
  proof artifacts, and tear down cleanly without touching the workspace .env NAS database.
  Use whenever you need end-to-end proof that a Lunaria UI, API, or database change works.
---

# Verify Lunaria

Drive the real Lunaria web application (`website/`, Next.js 14) and REST API (`backend/`, NestJS) against a completely isolated, disposable PostgreSQL database.

> **CRITICAL ISOLATION RULE:** The workspace `.env` may point to a live production/NAS PostgreSQL instance (`bryan-nas.gkhomenetwork.lan`) and `PLAID_ENV=production`. **Never** run `pnpm db:push`, `pnpm db:seed`, `pnpm db:clear`, or `pnpm dev` directly against `.env` for verification. Always use `scripts/control-lunaria.mjs`, which refuses any non-loopback `DATABASE_URL` or any URL matching `.env`, runs an ephemeral Docker PostgreSQL container on a free loopback port, and overrides all external service keys (`PLAID_ENV=sandbox`, dummy Plaid/Google keys, empty Gemini/Resend/Polygon keys).

## Surfaces

- **Primary:** Web UI (`website/`, Next.js 14 App Router, hash-routed views `#dashboard`, `#transactions`, `#recurring`, `#investments`, `#budget`, `#cashflow`, `#accounts`, `#settings`, plus `/privacy`).
- **Secondary:** NestJS REST API (`backend/`, proxied through the web origin at `/api/*` so `HttpOnly` JWT cookies are same-origin), plus headless agent endpoints (`/api/ai/agent/*`).

## Launch

Start a fresh, isolated Lunaria instance from an empty database (ephemeral PostgreSQL container -> Drizzle schema push -> `packages/db/scripts/seed.cjs` -> NestJS backend -> Next.js frontend -> headless Chrome/Edge CDP):

```bash
node .agents/skills/verify-lunaria/scripts/control-lunaria.mjs launch --run-id verify-01
```

Optional flags:
- `--build` — rebuild `@lunaria/types`, `@lunaria/db`, and `@lunaria/backend` before starting (automatically builds if `dist/` is missing).
- `--web-port <n>`, `--api-port <n>`, `--pg-port <n>`, `--cdp-port <n>` — pin specific loopback ports (defaults to free OS-assigned ports so concurrent runs stay isolated).
- `--database-url <postgresql://...@127.0.0.1:<port>/<db>>` — use a pre-existing disposable loopback PostgreSQL instead of Docker (refuses remote hosts and `.env`'s URL).
- `--evidence-dir <path>` — override proof output directory (defaults to `tmp/verify-lunaria/evidence/<run-id>/`).
- `--no-seed` — skip `seed.cjs` when testing an empty-database flow.

**Readiness definition:** `launch` exits `0` only after:
1. PostgreSQL accepts a real `SELECT 1` query (not merely container start).
2. `drizzle-kit push --force` and `seed.cjs` succeed (`demo@lunaria.finance`, 4 accounts totaling `$180,629.70` net worth, 4 holdings, 16 transactions).
3. `GET http://127.0.0.1:<apiPort>/api/auth/me` responds `401` (NestJS listening, routes mounted, auth guard enforced).
4. `GET http://127.0.0.1:<webPort>/` responds `200` with `Lunaria` AND `GET http://127.0.0.1:<webPort>/api/auth/me` responds `401` (Next.js `/api/*` proxy rewrite wired to the isolated backend).
5. Headless Chromium/Edge responds on `http://127.0.0.1:<cdpPort>/json/version`.

Then authenticate the browser session through the real `POST /api/auth/demo-login` `HttpOnly` cookie flow:

```bash
node .agents/skills/verify-lunaria/scripts/control-lunaria.mjs browser login --run-id verify-01
```

**Isolation & concurrency:** Multiple runs can execute side by side by passing distinct `--run-id` values (each gets its own free ports, Docker container `lunaria-verify-pg-<run-id>`, scratch dir `tmp/verify-lunaria/runs/<run-id>/`, browser profile, and evidence dir). Never drive an instance not started by your run.

## Doctor

Run this read-only health check before driving features and whenever anything looks off:

```bash
node .agents/skills/verify-lunaria/scripts/control-lunaria.mjs doctor --run-id verify-01
```

`doctor` verifies without mutating state:
- `db_isolation`: database URL is loopback and distinct from `.env`.
- `git_commit`: current `HEAD` matches the revision launched.
- `backend_pid`, `website_pid`, `browser_pid`, `pg_container`: every process/container started by this run is alive.
- `db_seeded`: `demo@lunaria.finance` and seeded accounts/transactions exist in the isolated DB.
- `website_http`: `<webUrl>/` returns `200`.
- `auth_session`: unauthenticated `/api/auth/me` returns `401`, and (after `browser login`) the run's `lunaria_token` cookie returns `200` for `demo@lunaria.finance`.
- `browser_cdp`: headless browser debugging port responds.

If `doctor` exits non-zero, do not trust test results from that instance — inspect `tmp/verify-lunaria/runs/<run-id>/*.log`, run `cleanup`, and re-launch.

## Drive

Read [`features/README.md`](./features/README.md) first, then follow the matching feature file under [`features/`](./features/).

All driving commands use `node .agents/skills/verify-lunaria/scripts/control-lunaria.mjs` (pass `--run-id <id>`, or omit it when only one run is active):

```bash
# Navigate to a route or view hash
node .agents/skills/verify-lunaria/scripts/control-lunaria.mjs browser goto "/#transactions"

# Click by accessible role + name (preferred) or visible text/selector
node .agents/skills/verify-lunaria/scripts/control-lunaria.mjs browser click --role button --name "Monthly Budget"
node .agents/skills/verify-lunaria/scripts/control-lunaria.mjs browser click --role button --name "Add Category"

# Fill inputs (use --blur when a React input saves on blur, e.g. BudgetView amounts)
node .agents/skills/verify-lunaria/scripts/control-lunaria.mjs browser fill --placeholder "Search merchant, store, or description..." --value "Whole Foods"
node .agents/skills/verify-lunaria/scripts/control-lunaria.mjs browser fill --placeholder "e.g. Travel, Gym, Coffee" --value "Pet Care"

# Select dropdown option by value or visible label
node .agents/skills/verify-lunaria/scripts/control-lunaria.mjs browser select --aria-label "Filter by frequency" --value "MONTHLY"

# Dispatch keyboard shortcuts
node .agents/skills/verify-lunaria/scripts/control-lunaria.mjs browser press --key "Control+k"
node .agents/skills/verify-lunaria/scripts/control-lunaria.mjs browser press --key "Escape"

# Wait for rendered text or disappearance (prefer wait over fixed sleeps)
node .agents/skills/verify-lunaria/scripts/control-lunaria.mjs browser wait --text "Whole Foods Market" --timeout 10000

# Inspect API & isolated DB state to prove backend persistence
node .agents/skills/verify-lunaria/scripts/control-lunaria.mjs api GET /transactions?limit=50
node .agents/skills/verify-lunaria/scripts/control-lunaria.mjs db "SELECT name, category FROM transactions WHERE name LIKE 'Whole Foods%';"
```

## Evidence

Store all proof artifacts under `tmp/verify-lunaria/evidence/<run-id>/<feature>/` (relative `--path` arguments in `snapshot` and `screenshot` resolve inside the run's evidence directory automatically; `tmp/` is gitignored).

```bash
node .agents/skills/verify-lunaria/scripts/control-lunaria.mjs browser snapshot --aria --path transactions/after-recategorize.aria.txt
node .agents/skills/verify-lunaria/scripts/control-lunaria.mjs browser screenshot --path transactions/after-recategorize.png
```

**Proof standards:**
1. Exercise the real user path in the browser (clicks, inputs, reloads), not internal state setters or test-only endpoints. (Exception: `POST /api/auth/demo-login` is the app's documented dev session boundary replacing external Google OAuth, and it issues the real signed JWT `HttpOnly` cookie verified by `/api/auth/me`.)
2. Capture both the user action / before-state and the resulting state after persistence (for mutations, reload the page or navigate away and back, AND confirm the stored row via `api` or `db`).
3. Include both an ARIA snapshot (`.aria.txt`) and a PNG screenshot (`.png`) with Lunaria's UI identity visible, plus saved JSON stdout for API/DB checks.
4. External third-party boundaries (Plaid Link, Polygon.io, Gemini AI, Resend email, Web Push) are intentionally disabled/sandboxed in isolated runs — never point verification at live third-party credentials. If a journey depends on live Plaid or Gemini responses, report it as blocked by external boundary rather than claiming it verified.

## Cleanup

Always run cleanup when finished AND after any failed verification attempt:

```bash
node .agents/skills/verify-lunaria/scripts/control-lunaria.mjs cleanup --run-id verify-01
```

**Cleanup contract:**
- Terminates **only** the exact PIDs (`browserPid`, `websitePid`, `backendPid`) recorded in `tmp/verify-lunaria/runs/<run-id>/state.json` — never kills by process name (`node`, `chrome`, `msedge`).
- Removes **only** the exact Docker container `lunaria-verify-pg-<run-id>` started by the run.
- Deletes scratch state (`tmp/verify-lunaria/runs/<run-id>/`, including logs and temporary browser profile).
- **Never deletes** `tmp/verify-lunaria/evidence/<run-id>/`. Confirm proof artifacts remain on disk after `cleanup` exits.

## Helpers

- [`scripts/control-lunaria.mjs`](./scripts/control-lunaria.mjs) — Zero-dependency Node.js (v22+) CLI wrapping Docker Postgres lifecycle, Drizzle schema push + demo seed, isolated backend & Next.js server startup, native CDP browser control, authenticated API probes, isolated DB queries, `doctor`, and targeted `cleanup`. Run `node .agents/skills/verify-lunaria/scripts/control-lunaria.mjs --help` for full syntax.
