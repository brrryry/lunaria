# Transactions and Categorization

Transactions and Categorization lets a user search and filter synced bank transactions, inspect inflow/outflow totals, recategorize a transaction (optionally creating a merchant rule), and see the updated category persisted across reloads and database queries.

## Sub-features

- `tx-list` displays all 16 seeded transactions with inflow and outflow totals.
- `tx-search` narrows the list by merchant or description and shows an empty state for non-matching queries.
- `tx-reset` clears active search and dropdown filters back to the full list.
- `tx-recategorize` opens `CategoryPickerModal`, assigns a new category to a transaction, and persists both the transaction update and merchant rule.

## How to get to it (user POV)

- Choose `Transactions` in the left sidebar (or navigate to `/#transactions`).
- Choose `View all` inside the `Recent Activity` dashboard widget.
- Click a category from `Budget` or `Cash Flow` to jump into `Transactions` pre-filtered to that category.

## Driving it with control-lunaria

Preconditions:

- Isolated Lunaria stack is launched, `doctor` passes, and browser is logged in as `demo@lunaria.finance`.
- Baseline seed contains 16 transactions including `Whole Foods Market` (`$164.20`, category `Food & Lifestyle`, date `2026-09-02`).

- **Open Transactions view.** Choose `Transactions` in the sidebar. Run `node .agents/skills/verify-lunaria/scripts/control-lunaria.mjs browser click --role button --name "Transactions"` and `node .agents/skills/verify-lunaria/scripts/control-lunaria.mjs browser wait --text "Showing 16 of 16 synced transactions"`. Capture before-state with `browser snapshot --aria --path transactions/before.aria.txt`.
- **Search by merchant.** Type `Whole Foods` into the search bar. Run `node .agents/skills/verify-lunaria/scripts/control-lunaria.mjs browser fill --placeholder "Search merchant, store, or description..." --value "Whole Foods"` and `browser wait --text "Showing 1 of 16 synced transactions"`. `Whole Foods Market` (`-$164.20`) is visible and `Netflix Monthly Premium` is hidden.
- **Verify empty state and reset.** Replace search with `NoSuchMerchantXYZ` via `browser fill --placeholder "Search merchant, store, or description..." --value "NoSuchMerchantXYZ"` and `browser wait --text "No transactions to display"`. Reset filters via `browser click --role button --name "Reset"` and `browser wait --text "Showing 16 of 16 synced transactions"`.
- **Recategorize a transaction.** Filter to `Whole Foods` again (`browser fill --placeholder "Search merchant, store, or description..." --value "Whole Foods"` and `browser wait --text "Showing 1 of 16 synced transactions"`), click its category badge (`browser click --role button --name "Click to edit category"`), wait for `Edit Category` (`browser wait --text "Edit Category"`), and choose `Groceries` (`browser click --role button --name "Groceries"`). Wait for the modal to close (`browser wait --gone "Edit Category"`).
- **Confirm persistence via reload and DB.** Reload `/#transactions` (`browser goto "/#transactions"`), search `Whole Foods`, and verify the row's category badge now reads `Groceries`. Independently confirm the database row and merchant rule via `node .agents/skills/verify-lunaria/scripts/control-lunaria.mjs db "SELECT name, merchant_name, category FROM transactions WHERE name = 'Whole Foods Market';"` and `db "SELECT merchant_pattern, target_category FROM category_rules;"`.
- **Proof.** Capture `browser snapshot --aria --path transactions/after-recategorize.aria.txt` and `browser screenshot --path transactions/after-recategorize.png` showing `Whole Foods Market` categorized as `Groceries`.

## Gotchas

- `packages/db/scripts/seed.cjs` anchors transaction dates relative to a fixed date (`2026-09-03`), producing dates in August–September 2026. The default date filter is `All Time` (all 16 rows visible), whereas switching to `Last 7 Days` or `Last Month` filters relative to today's wall-clock date and will return 0 rows unless transactions exist in the current window.
- `CategoryPickerModal` enables `Rule: Apply to all transactions from this merchant` by default, so recategorizing `Whole Foods Market` also inserts a row into `category_rules`.
- Several seeded transactions use raw category strings (`Food & Lifestyle`, `Discretionary`, `Living Expenses`) that map cleanly through `getTransactionDisplayCategory`; after clicking a system category like `Groceries`, the stored DB value becomes `Groceries`.
