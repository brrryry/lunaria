# Auth and Dashboard

Auth and Dashboard verifies that unauthenticated visitors see the Lunaria sign-in gate, authenticated users land on their personalized financial dashboard with live seeded balances, and widget layout edits persist across reloads.

## Sub-features

- `auth-gate` blocks unauthenticated access and renders the `Continue with Google` login screen.
- `auth-session` establishes an `HttpOnly` cookie session and loads the authenticated dashboard for `Alex Mercer`.
- `dashboard-customize` enters edit mode, hides or moves a widget, saves automatically, and survives a page reload.
- `dashboard-reset` restores the default 7-widget layout.
- `auth-signout` clears the session cookie and returns to the login screen.

## How to get to it (user POV)

- Open `http://127.0.0.1:<webPort>/` while logged out to reach the login screen.
- Sign in to land on `#dashboard` (or choose `Dashboard` in the left sidebar from any view).
- Choose `Customize` in the dashboard header to edit widget order, width, or visibility.
- Open the profile avatar menu in the top-right header and choose `Sign Out` to log out.

## Driving it with control-lunaria

Preconditions:

- Isolated Lunaria stack is launched and `doctor` passes.
- Browser has not yet logged in (or has signed out).

- **Verify unauthenticated gate.** Open `/` before logging in. Run `node .agents/skills/verify-lunaria/scripts/control-lunaria.mjs browser goto "/"` and `node .agents/skills/verify-lunaria/scripts/control-lunaria.mjs browser wait --text "Continue with Google"`. Capture `browser snapshot --aria --path auth-and-dashboard/login-gate.aria.txt`. Unauthenticated `api GET /auth/me --unauth --allow-error` returns HTTP `401`.
- **Sign in via cookie session.** Authenticate the demo user. Run `node .agents/skills/verify-lunaria/scripts/control-lunaria.mjs browser login --email demo@lunaria.finance` and `node .agents/skills/verify-lunaria/scripts/control-lunaria.mjs browser wait --text "Welcome back, Alex"`. The dashboard displays `4 Plaid accounts connected & synchronized with PostgreSQL` and the `Net Worth Overview` widget.
- **Enter customize mode and hide a widget.** Choose `Customize`. Run `node .agents/skills/verify-lunaria/scripts/control-lunaria.mjs browser click --role button --name "Customize"` and `node .agents/skills/verify-lunaria/scripts/control-lunaria.mjs browser wait --text "Drag and drop cards to reorder"`. Hide the first widget with `node .agents/skills/verify-lunaria/scripts/control-lunaria.mjs browser click --role button --name "Hide Card" --index 0` and exit edit mode with `node .agents/skills/verify-lunaria/scripts/control-lunaria.mjs browser click --role button --name "Done"`. `Net Worth Overview` is no longer visible in the dashboard grid.
- **Confirm layout persistence across reload and API.** Reload the page via `node .agents/skills/verify-lunaria/scripts/control-lunaria.mjs browser goto "/#dashboard"` and `node .agents/skills/verify-lunaria/scripts/control-lunaria.mjs browser wait --text "Welcome back, Alex"`. Confirm `Net Worth Overview` stays hidden, and run `node .agents/skills/verify-lunaria/scripts/control-lunaria.mjs api GET /widgets` to verify the first widget has `"visible": false`.
- **Restore default layout.** Re-enter edit mode (`browser click --role button --name "Customize"`), click `Reset` (`browser click --role button --name "Reset"`), then `Done` (`browser click --role button --name "Done"`). `Net Worth Overview` reappears.
- **Proof.** Capture `browser snapshot --aria --path auth-and-dashboard/dashboard.aria.txt` and `browser screenshot --path auth-and-dashboard/dashboard.png` showing `Welcome back, Alex`, the sidebar navigation, and the restored widget grid.
- **Sign out.** Open the profile menu and sign out, or verify `POST /api/auth/logout` clears the session and reloads to `Continue with Google`.

## Gotchas

- `LoginView` does not render a demo-login button in the DOM; `browser login` invokes the real `POST /api/auth/demo-login` endpoint from page context so the browser receives the `HttpOnly` `lunaria_token` cookie on the same origin.
- Clicking inside a dashboard widget card (outside buttons/charts) navigates to that widget's detail tab (for example, clicking `Net Worth Overview` opens `#accounts`). Use `Customize` before interacting with widget cards for layout edits.
- Widget layout is cached in `localStorage` (`lunaria_dashboard_widgets`) AND persisted to PostgreSQL via `PUT /api/widgets`. Always confirm persistence with `api GET /widgets` or `db`, not `localStorage` alone.
