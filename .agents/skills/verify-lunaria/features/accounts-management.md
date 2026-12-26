# Accounts Management

Accounts Management lets a user inspect linked institutions and account groups, toggle whether an account is tracked in totals, set or edit a credit card's credit limit, and verify live credit utilization updates and persistence.

## Sub-features

- `accounts-grouped` displays the 4 seeded accounts grouped into `Cash & Depository`, `Credit Cards`, and `Investments & Brokerage`.
- `accounts-credit-limit` sets a manual credit limit on `Freedom Unlimited` and computes card and overall revolving credit utilization.
- `accounts-toggle-track` marks an account `Untracked` (excluding it from totals) and restores it to `Tracked`.
- `accounts-institutions-modal` lists the 3 connected institutions (`Chase Bank`, `Marcus by Goldman Sachs`, `Fidelity Investments`).

## How to get to it (user POV)

- Choose `Accounts` in the left sidebar (or navigate to `/#accounts`).
- Click the `Net Worth Overview` widget card on `#dashboard`.

## Driving it with control-lunaria

Preconditions:

- Isolated Lunaria stack is launched, `doctor` passes, and browser is logged in as `demo@lunaria.finance`.
- Seeded credit card `Freedom Unlimited` has `current_balance = 1240.80` and `available_balance = null` (so it displays `Limit not reported by bank` and a `Set Limit` button).

- **Open Accounts view.** Choose `Accounts` in the sidebar. Run `node .agents/skills/verify-lunaria/scripts/control-lunaria.mjs browser click --role button --name "Accounts"` and `browser wait --text "Connected Institutions & Accounts"`. Confirm `3 Connected`, `Tracked Accounts` = `4`, and `Freedom Unlimited` are visible. Capture `browser snapshot --aria --path accounts/before.aria.txt`.
- **Set credit limit on Freedom Unlimited.** Click `Set Limit` (`browser click --role button --name "Set Limit"`), enter `10000` (`browser fill --placeholder "e.g. 10000" --value "10000"`), and click `Save` (`browser click --role button --name "Save"`). Wait for `Limit: $10,000` (`browser wait --text "Limit: $10,000"`). The card now shows `Credit Utilization`, `12.4%`, `Good (<30%)`, and the header shows the `Revolving Credit Used` pill.
- **Toggle tracking off and back on.** Click the first `Tracked` button (`browser click --role button --name "Tracked" --index 0`), wait for `Untracked` (`browser wait --text "Untracked"`), confirm `Untracked / Hidden` pill appears (`1`), then click `Untracked` (`browser click --role button --name "Untracked" --index 0`) and wait for `Untracked` to disappear (`browser wait --gone "Untracked"`).
- **Confirm persistence via reload and DB.** Reload `/#accounts` (`browser goto "/#accounts"`), wait for `Limit: $10,000`, and run `node .agents/skills/verify-lunaria/scripts/control-lunaria.mjs db "SELECT name, current_balance, credit_limit, is_hidden FROM accounts ORDER BY name;"` to confirm `Freedom Unlimited` has `credit_limit = 10000` and all 4 accounts have `is_hidden = false`.
- **Proof.** Capture `browser snapshot --aria --path accounts/after-limit.aria.txt` and `browser screenshot --path accounts/after-limit.png` showing `Freedom Unlimited` at `12.4%` utilization and `Limit: $10,000`.

## Gotchas

- Do **not** click `Sync Fresh Data` or `Link Bank` expecting live bank pulls in an isolated verification run — Plaid credentials are intentionally stubbed (`PLAID_ENV=sandbox`, dummy keys) so external Plaid APIs are never called.
- Removing an account or unlinking an institution via the trash icon deletes rows permanently for that run; if testing deletion, run it last or re-seed afterwards.
- Credit utilization percentage is computed from `currentBalance / creditLimit * 100`; for `Freedom Unlimited` (`$1,240.80 / $10,000`), expect `12.4%` (`Good (<30%)`).
