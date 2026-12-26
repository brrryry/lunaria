# Monthly Budget

Monthly Budget lets a user plan zero-based monthly income and expense envelopes, edit category amounts inline, add custom budgeted categories, navigate across months, and verify that targets persist to PostgreSQL.

## Sub-features

- `budget-view` loads the monthly allocation overview (`Left to Budget`, `Planned Income`, `Budgeted Spend`, `Actual Spent`).
- `budget-add-category` creates a custom category target via the `Add Category` form and saves it to both categories and budgets.
- `budget-inline-edit` updates an envelope amount inline on blur and recalculates `Left to Budget`.
- `budget-month-nav` switches between previous, next, and current months (`Today`).
- `budget-swap-sections` toggles whether Income Streams or Expense Envelopes renders first.

## How to get to it (user POV)

- Choose `Monthly Budget` in the left sidebar (or navigate to `/#budget`).
- Click the `Budget Snapshot` or `Spending Breakdown` widget card on `#dashboard`.

## Driving it with control-lunaria

Preconditions:

- Isolated Lunaria stack is launched, `doctor` passes, and browser is logged in as `demo@lunaria.finance`.

- **Open Monthly Budget.** Choose `Monthly Budget` in the sidebar. Run `node .agents/skills/verify-lunaria/scripts/control-lunaria.mjs browser click --role button --name "Monthly Budget"` and `browser wait --text "Zero-based envelope planning"`. Capture before-state with `browser snapshot --aria --path monthly-budget/before.aria.txt`.
- **Add a custom category target.** Click `Add Category` (`browser click --role button --name "Add Category"`), wait for `Add Category Target` (`browser wait --text "Add Category Target"`), fill the name (`browser fill --placeholder "e.g. Travel, Gym, Coffee" --value "Pet Care"`), fill the amount (`browser fill --placeholder "0.00" --value "250"`), and submit (`browser click --role button --name "Save Category"`). Wait for `Pet Care` and the save indicator (`browser wait --text "Pet Care"`).
- **Filter envelopes.** Type `Pet Care` into the filter box (`browser fill --placeholder "Filter categories..." --value "Pet Care"`). `Pet Care` appears under `Expense Envelopes` with `$250.00` reflected in `Budgeted Spend`.
- **Confirm persistence across reload and DB.** Reload `/#budget` (`browser goto "/#budget"`), wait for `Zero-based envelope planning`, and confirm `Pet Care` and `$250.00` remain. Verify stored rows via `node .agents/skills/verify-lunaria/scripts/control-lunaria.mjs db "SELECT month, category, type, budgeted_amount FROM category_budgets WHERE category = 'Pet Care';"` and `api GET /budget`.
- **Proof.** Capture `browser snapshot --aria --path monthly-budget/after-add.aria.txt` and `browser screenshot --path monthly-budget/after-add.png` showing `Pet Care` and the updated `Budgeted Spend` KPI.

## Gotchas

- Inline envelope inputs only persist on `blur` (`PUT /api/budget`), not on `change`. Always pass `--blur` when using `browser fill` on an inline budget amount input.
- Because `seed.cjs` seeds transactions in August–September 2026, `Actual Spent` in the default current month may be `$0.00` until you navigate with `Previous Month` (`title="Previous Month"`) to `September 2026`.
- `Adjust future budget sheets` is checked by default in the `Add Category` form, which propagates the target to upcoming months in `category_budgets`.
- `Add Category` also creates a matching row in the `categories` table if one does not exist, so the new category becomes available in `Transactions` as well.
