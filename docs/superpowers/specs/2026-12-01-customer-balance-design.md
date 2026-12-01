# Tindahan: running balance on each customer

Date: 2026-12-01
Status: approved by the owner

## Why

Each phone listens to every utang entry ever written (`index.html`: `on(col('entries'), …)`). Firestore re-reads a
listener in full after 30 minutes offline, so reads per reopen grow with the store's whole utang history. Goal: lists and
totals read a balance stored on the customer; full history loads only for the customer being viewed.

## Data

- `stores/{sid}/customers/{cid}` gains:
  - `bal`: number. The utang balance: + for `utang` and `start` entries, − for `bayad`.
  - `lastEntry`: string or null. The ID of the entry whose write last changed `bal`; the rules use it to verify helper writes.
- Entries are unchanged, except that the utang entry made by a sale gets **the sale's ID** as its doc ID. Voids can then
  delete it without a query. Older entries keep random IDs.

## Rules (`firestore.rules`)

- Customers: add `bal` (number or null) and `lastEntry` (string or null) to the allowed keys.
- Owner: may create or update customers freely, as today, including setting `bal` directly (restore, migration, fixes).
- Helper, customer **create**: allowed if `bal` is absent, null or 0 and `lastEntry` is absent or null. Also allowed if
  `lastEntry` names an entry created in the **same batch** (it doesn't exist before, `getAfter` has it), whose `cust` is
  this customer, whose type is `start` or `utang`, and `bal == entry.amt`.
- Helper, customer **update**:
  - Today's rule stands: only `phone`, `due` and `reminded` change.
  - Also allowed: `bal` and `lastEntry` (optionally with `due`, `phone` and `reminded`) change when `lastEntry` is a **new**
    entry. That means it doesn't exist before the write, exists after it, its `cust` is this customer, and
    `request.resource.data.bal == resource.data.get('bal', 0) + (entry.type == 'bayad' ? -entry.amt : entry.amt)`.
  - `FieldValue.increment` is fine, because the rules see the result.
- Helper, entry **create**: in addition to today's checks, `getAfter(customers/{cust}).data.lastEntry == {entryId}`. This
  means a helper can't add an entry without updating the balance in the same batch. Owner entry creates are exempt
  (restore and migration write entries in bulk).
- Everything else stays as it is: helpers still can't delete entries or customers, and the earlier rules (name required,
  amount ≥ 0, single void, invites, one store per person) still hold.

## App writes (all in one batch per action)

- **Utang sale (checkout):** the sale doc is written as today, separately. Then one batch: create the entry
  `entries/{saleId}` `{cust, t, type: 'utang', amt: total, note, sale: saleId, by}`, and update the customer with
  `{bal: increment(total), lastEntry: saleId}`.
- **Add utang / Record payment (`A.addEntry`):** create the entry with a new ID `e`, and update the customer with
  `{bal: increment(±amt), lastEntry: e}`. When a payment brings `bal` to 0 or below, also set `due: null`.
- **New customer with starting balance (`A.addCust`):** create the customer `{name, phone, due: null, reminded: null,
  bal: start, lastEntry: e}` and the `start` entry `e`. With no starting balance: `bal: 0, lastEntry: null`.
- **Remove entry (`A.delEntry`, owner):** delete the entry, and update the customer with `{bal: increment(reverse of
  that entry)}`.
- **Void a utang sale (owner):** in the same void batch, delete `entries/{saleId}` and every older entry whose `sale ==
  saleId` (found with a `where('sale', '==', id)` query; the cache is fine). Update the customer with `{bal:
  increment(-sum of the deleted amounts)}`. If the query finds nothing (offline, nothing cached), use `-sale.total` with
  `entries/{saleId}`. If the void is refused, the balance change is refused with it.
- **Delete customer (owner):** delete their entries (query `cust == id`) and the customer, as today.

## Reads

- **Listeners:** members, store, products, customers, today's sales (as today), and **today's entries**
  (`where('t', '>=', startOfToday())`). The all-entries listener is removed.
- **Balances everywhere** (Utang list, totals, due tags, PickSheet, CustSheet header, reminder text, Report "Total utang
  owed") use `bal` (`r2(+c.bal || 0)`).
- **CustSheet history:** while a customer's panel is open, listen to `entries where cust == id` and unsubscribe on close.
- **Report figures from entries** ("Utang collected", "Cash/GCash in" from payments, "New utang given" if it uses entries):
  - Today: from today's entries listener.
  - 7/30 days: entries `t >= since30()` loaded on demand, together with the existing `loadRecent()`.
  - A picked month: entries for that month fetched and cached the same way as the month's sales.

## Migration (owner only, once per session)

After the first **server** snapshot of customers, if any customer has no `bal` (undefined): read all entries once from
the server, compute each customer's balance, and batch update `{bal, lastEntry: null}` for those customers (≤ 500 per
batch). Helpers display `bal` as 0 until the owner's app has migrated. The live store has only test data now.

## Backup and restore

- Backup: customers carry `bal` and `lastEntry`, from the server read as today.
- Restore (owner, empty store only, as today): **recompute** each customer's `bal` from the backup's entries (don't trust
  the file's `bal`), and set `lastEntry: null`.
- `BACKUP_FIELDS` customers: add `bal: 'n'` and `lastEntry: 's'`.
- Sample store: set each customer's `bal` from its entries.

## Model functions (inside the MODEL markers, with unit tests)

- `balDelta(entry) -> number`: `+amt` for utang and start, `−amt` for bayad.
- `balancesOf(entries) -> {[cust]: number}`: rounded with `r2`.
- Keep `balance(c)` working for backup code and tests (sum over `c.entries`), but the UI uses `bal`.

## Tests

- **Rules:**
  - A helper creates an entry without updating the customer → fails.
  - A helper changes `bal` without a new entry → fails.
  - A helper's batch with the wrong delta → fails.
  - A helper's correct utang batch and correct payment batch → succeed.
  - A helper creates a customer with `bal: 50` and no entry → fails.
  - A helper creates a customer with a matching `start` entry in the same batch → succeeds.
  - The owner sets `bal` directly → succeeds.
  - A helper's entry with `lastEntry` pointing at an entry that already existed → fails.
- **Model:** `balDelta` and `balancesOf`.
- **Smoke (Playwright, emulators):**
  - The existing utang, pack-void and helper tests keep passing.
  - New: record a payment and see the Utang list balance drop.
  - New: open a customer and see their history entries load.
  - New: the helper test also does a utang sale, and the owner sees the customer's balance rise.

## Not in scope

UI redesign, new features, changes to other collections.
