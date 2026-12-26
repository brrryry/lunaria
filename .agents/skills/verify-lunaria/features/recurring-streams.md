# Recurring Streams

Recurring Streams lets a user inspect detected or manually added subscriptions, recurring bills, and regular income streams, filter them by search or frequency, and add or remove manual recurring entries with database persistence.

## Sub-features

- `recurring-overview` renders the 4 summary metric cards (`Monthly Bills & Subscriptions`, `Expected Monthly Inflow`, `Net Monthly Recurring`, `Total Tracked Streams`).
- `recurring-add-manual` creates a manual recurring expense or income item via `Add Manual` and updates monthly totals.
- `recurring-filter` filters streams by merchant/category search and frequency selector (`Monthly`, `Weekly`, `Bi-Weekly`, `Annually`).
- `recurring-delete-manual` deletes a manual recurring item and updates both the list and monthly totals.

## How to get to it (user POV)

- Choose `Recurring` in the left sidebar (or navigate to `/#recurring`).
- Click the `Recurring & Bills` widget card on `#dashboard`.

## Driving it with control-lunaria

Preconditions:

- Isolated Lunaria stack is launched, `doctor` passes, and browser is logged in as `demo@lunaria.finance`.

- **Open Recurring view.** Choose `Recurring` in the sidebar. Run `node .agents/skills/verify-lunaria/scripts/control-lunaria.mjs browser click --role button --name "Recurring"` and `browser wait --text "Recurring Transactions"`. Capture before-state with `browser snapshot --aria --path recurring/before.aria.txt`.
- **Add a manual recurring bill.** Click `Add Manual` (`browser click --role button --name "Add Manual"`), wait for `Add Manual Recurring Bill or Income` (`browser wait --text "Add Manual Recurring Bill or Income"`), enter merchant name (`browser fill --placeholder "e.g. Rent Check, Gym, Freelance Retainer" --value "Fiber Internet"`), enter amount (`browser fill --placeholder "0.00" --value "79.99"`), enter optional category (`browser fill --placeholder "e.g. Housing & Rent, Utilities & Bills" --value "Utilities"`), and submit (`browser click --role button --name "Save Item"`). Wait for `Fiber Internet` (`browser wait --text "Fiber Internet"`).
- **Filter by search and frequency.** Filter to `Fiber` (`browser fill --placeholder "Search merchant, category..." --value "Fiber"`) and select `MONTHLY` (`browser select --aria-label "Filter by frequency" --value "MONTHLY"`). `Fiber Internet` remains visible with `$79.99 /monthly`.
- **Confirm persistence across reload and DB.** Reload `/#recurring` (`browser goto "/#recurring"`), wait for `Fiber Internet`, and confirm via `node .agents/skills/verify-lunaria/scripts/control-lunaria.mjs db "SELECT merchant_name, flow_type, frequency, amount FROM manual_recurring_streams WHERE merchant_name = 'Fiber Internet';"` and `api GET /plaid/recurring`.
- **Proof.** Capture `browser snapshot --aria --path recurring/after-add.aria.txt` and `browser screenshot --path recurring/after-add.png` showing `Fiber Internet` and updated monthly outflow totals.
- **Delete manual item and verify removal.** Click `Delete` on `Fiber Internet` (`browser click --role button --name "Delete manual recurring item"`), wait for `Fiber Internet` to disappear (`browser wait --gone "Fiber Internet"`), and confirm `db "SELECT count(*)::int AS count FROM manual_recurring_streams WHERE merchant_name = 'Fiber Internet';"` returns `0`.

## Gotchas

- Because isolated runs disable live Plaid API calls, Plaid's remote `/transactions/recurring/get` endpoint does not populate streams; `GET /api/plaid/recurring` gracefully falls back to local transaction cadence detection and `manual_recurring_streams`.
- If a seeded transaction appears only once in the 30-day window, cadence detection may not classify it as recurring; use `Add Manual` to prove full create/list/filter/delete persistence deterministically.
- Deleting a manual item removes it immediately (no confirmation modal), whereas dismissing an auto-detected stream moves it to the `Removed` tab where it can be restored.
