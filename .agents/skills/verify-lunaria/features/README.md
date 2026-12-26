# Lunaria verification map

This directory is the maintained source for verifying the user-facing behavior of Lunaria. Read this index before driving the app, then use the matching feature file as the recipe.

## Baseline preconditions

- Launch an isolated Lunaria run with `node .agents/skills/verify-lunaria/scripts/control-lunaria.mjs launch --run-id <run-id>`.
- Confirm `doctor` passes (`ok: true`) with a loopback `DATABASE_URL` distinct from `.env`, matching `git_commit`, and seeded `demo@lunaria.finance` data (4 accounts, Net Worth `$180,629.70`, 4 holdings, 16 transactions).
- Authenticate the browser via `browser login --run-id <run-id>` (sets the real `HttpOnly` `lunaria_token` cookie via `POST /api/auth/demo-login`).
- Never drive an instance that was not started by your verification run, and never point a run at the workspace `.env` NAS database.

## Driving conventions

- Start every recipe from the authenticated baseline state unless its preconditions say otherwise.
- Prefer ARIA roles, accessible names, labels, and placeholders over CSS class names or pixel coordinates.
- Treat every command as literal and pass `--run-id <run-id>` consistently when multiple runs may exist.
- Run browser actions through `node .agents/skills/verify-lunaria/scripts/control-lunaria.mjs browser ...`.
- Run API and DB verification through `control-lunaria.mjs api ...` and `control-lunaria.mjs db ...`.
- After verifying a mutation, confirm persistence across a page reload AND via an independent `api` or `db` read. Never delete `tmp/verify-lunaria/evidence/<run-id>/` during cleanup.

## Proof and skip reporting

- Capture both the user action (or before-state) and the resulting persisted state, not only the final screen.
- UI proof includes an ARIA snapshot (`.aria.txt`) and a PNG screenshot (`.png`) showing Lunaria's shell and the changed state.
- Mutation proof includes a read-only second view (page reload + `api` or `db` query showing the stored row).
- Record the feature ID and entry point used with every artifact.
- Report an unreachable path (for example, live Plaid Link or Gemini API when keys are disabled) with the exact attempted command and unmet precondition. Do not claim it passed via another path.

## Feature entry contract

Each feature file starts with an H1 title and one paragraph describing the user-visible behavior. It then uses exactly four H2 sections in this order:

1. `Sub-features` lists short IDs with one line for each behavior.
2. `How to get to it (user POV)` lists every user entry point.
3. `Driving it with control-lunaria` starts with `Preconditions:` and uses labeled bullets pairing each user action with an exact command and observable result.
4. `Gotchas` lists traps that can waste or invalidate a verification run.

Keep implementation details out of the map. Name only user paths, stable handles, required state, commands, and observable proof.

## Features

- [Auth and Dashboard](./auth-and-dashboard.md) covers unauthenticated login gate, cookie session sign-in, dashboard widget layout customization, persistence, and sign-out.
- [Transactions and Categorization](./transactions-and-categorization.md) covers search, filtering, recategorizing transactions, merchant rules, and persistence.
- [Monthly Budget](./monthly-budget.md) covers month navigation, inline envelope editing, custom category target creation, section reordering, and persistence.
- [Accounts Management](./accounts-management.md) covers tracked/untracked toggles, credit card limit editing, revolving credit utilization calculation, and persistence.
- [Recurring Streams](./recurring-streams.md) covers manual recurring bill/income creation, tab and frequency filtering, deletion, and persistence.
