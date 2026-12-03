# Per-helper access switches Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The owner turns two powers on or off for each helper: **Products** (add, edit and delete products, and see cost) and **Void sales**. The server rules enforce both.

**Architecture:** Each helper's member doc gets an optional `perms` map, which only the owner can write. Firestore rules read it through a `perm(sid, k)` function. The app reads the helper's own `perms` from the member-doc listener it already has, and the existing `canSee(feature)` gate maps features to perms.

**Tech Stack:** a single-file app (`index.html`, Preact + htm + antd), Firestore security rules, `node:test` with `@firebase/rules-unit-testing`, and Playwright on the Firebase emulators.

**Spec:** `docs/superpowers/specs/2026-12-03-helper-permissions-design.md`

## Global Constraints

- The `perms` shape is `{products: bool, void: bool}`. A missing field or key means off, and no other keys are allowed.
- Only the owner writes `perms`, and only on docs with `role == 'helper'`. A helper never writes their own.
- `delete` and `manage` stay owner-only, and **Load sample store** is gated by `canSee('manage')`.
- A helper's balance decrease through Void needs `vEntry` to name an entry that this batch deletes, belonging to this customer, whose sale this batch voids. The new `bal` must be at most `resource.data.get('bal', 0)`.
- A switch flip saves at once, with no popup.
- New user-facing strings get a Tagalog entry in `TL`.
- Every existing test keeps passing: `npm test`, `npm run test:rules`, and `npm run test:e2e`.

## Review Focus

1. **A void by a helper on an utang sale with 2 or more entries.** All entries are deleted and the balance drops by their sum. Test: rules test `void helper voids utang sale with two entries` (Task 1).
2. **The owner turns Void off while the helper has the Void popup open.** The void is refused, and the sale, stock and balance stay unchanged. Test: rules test `void switch off: whole void batch fails` (Task 1).
3. **An owner void of an utang sale after the change.** It still works, now with `vEntry` set. Test: existing e2e void tests plus rules test `owner void batch with vEntry` (Task 1).
4. **A restore of an older backup without `vEntry`, and a new backup with it.** Both restore. Test: `npm test` model check plus the existing restore e2e test (Task 2).
5. **A helper whose Products switch is turned off while the product sheet is open.** Save is refused on sync with the existing failure message, and nothing is half-saved. Covered by rules test `products switch off: helper create fails` (Task 1). No new UI handling.

---

### Task 1: Firestore rules and rules tests

**Files:**
- Modify: `firestore.rules` (the members, products, sales, customers and entries blocks)
- Test: `tests/rules.test.mjs`

**Interfaces:**
- Produces: the rules function `perm(sid, k)`, and the customer field `vEntry` (a string or null, an entry ID).

- [ ] **Step 1: Write the failing tests** in `tests/rules.test.mjs`. Add a seed helper `grant(perms)` that sets `members/H.perms` with rules disabled, and a builder `voidBatch(uid, saleId, entryIds, custUpdate)` that marks the sale `{voided: true, vt}`, deletes each entry, and updates `customers/c1` with `custUpdate`. Seed an utang sale `u1` (`pay: 'utang', cust: 'c1'`) and set `e1.sale = 'u1'`. Tests:
  - `owner sets helper perms` → succeeds. `owner sets perms on owner doc` → fails. `helper sets own perms` → fails. `perms with unknown key {admin: true}` → fails. `perms value not bool` → fails.
  - `products switch on: helper creates, edits price, deletes product` → each succeeds. `products switch off: helper create fails` → fails. `void switch on only: helper create product fails` → fails.
  - `void switch on: helper voids cash sale a1 (voided, vt only)` → succeeds. `void switch on: helper voids already-voided sale` → fails. `void switch on: helper changes sale total` → fails.
  - `void helper voids utang sale` (`voidBatch('H','u1',['e1'],{bal: increment(-5), lastEntry: null, vEntry: 'e1'})`) → succeeds.
  - `void helper voids utang sale with two entries` (seed `e2`, sale `u1`, amt 3, bal 8) → succeeds.
  - `void helper lowers bal without voiding a sale` (`updateDoc c1 {bal: 0, vEntry: 'e1'}`, with no sale or entry change) → fails.
  - `void helper raises bal in a void batch` (`bal: increment(5)`) → fails.
  - `void helper deletes entry whose sale is not voided in the batch` → fails.
  - `void helper vEntry names another customer's entry` → fails.
  - `void switch off: whole void batch fails` → fails.
  - `owner void batch with vEntry` → succeeds.
  - `owner update with vEntry on an unmigrated customer (no bal)` → succeeds.

- [ ] **Step 2: Run** `npm run test:rules`. Expected: the new switch-on tests FAIL, the switch-off tests PASS, and the old tests PASS.

- [ ] **Step 3: Implement in `firestore.rules`:**
  - `function perm(sid, k) { return isMember(sid) && get(memberDoc(sid)).data.get('perms', {}).get(k, false) == true; }`
  - members `allow update`: `isOwner(sid) && resource.data.role == 'helper' && onlyKeys(['perms'])`, where `perms` is a map, its keys are only `products` and `void`, and each value is a bool.
  - products: create, update and delete with `isOwner(sid) || perm(sid, 'products')`. Keep the stock-only member path.
  - sales update: owner as today, `|| (perm(sid,'void') && onlyKeys(['voided','vt']) && request.resource.data.voided == true && resource.data.get('voided', false) != true)`.
  - entries delete: owner as today, `|| (perm(sid,'void') && resource != null && resource.data.get('sale', null) is string && getAfter(sales/<sale>).data.get('voided', false) == true && get(sales/<sale>).data.get('voided', false) != true)`.
  - customers: add `vEntry` to the `custOk` keys with `str(...)`. For update, add `|| (perm(sid,'void') && voidUpdateOk())`. `voidUpdateOk` checks: `onlyKeys(['bal','lastEntry','vEntry'])`; `bal <= resource.data.get('bal', 0)`; `lastEntry` unchanged or null; `vEntry` exists before and not after; its `cust == id`; and its `sale` was voided in this batch, using the same check as entries delete.

- [ ] **Step 4: Run** `npm run test:rules`. Expected: all PASS (97 old tests plus the new ones).

- [ ] **Step 5: Commit** with `feat: per-helper products and void permissions in firestore rules`.

### Task 2: App gating, void path and backup field

**Files:**
- Modify: `index.html`: the member listener (line 1432), the leave reset (line 1492), `canSee` (line 1068), the empty-Stock sample button (lines 1559-1561), `A.voidSale` (line 1131), and `BACKUP_FIELDS.customers` (line 935)

**Interfaces:**
- Consumes: `perm` rules and `vEntry` from Task 1.
- Produces: `S.perms: {products?: bool, void?: bool}`. `canSee(feature)` returns true for the owner; `S.perms.products` for `productEdit` and `cost`; `S.perms.void` for `void`; and false for `delete` and `manage` when the user is not the owner.

- [ ] **Step 1:** In the member listener, set `S.perms = d.data().perms || {}`. Reset it to `{}` with `S.role = null` on leave.
- [ ] **Step 2:** Rewrite `canSee` to the mapping above, and update its comment.
- [ ] **Step 3:** Change the empty-Stock **Load sample store** button gate from `canSee('productEdit')` to `canSee('manage')`. Keep the Add product button on `productEdit`.
- [ ] **Step 4:** In `A.voidSale`, add `vEntry: ids[0]` to the customer update when `es.length`.
- [ ] **Step 5:** Add `vEntry: 's'` to `BACKUP_FIELDS.customers`.
- [ ] **Step 6: Run** `npm test && npm run test:rules && npm run test:e2e`. Expected: all PASS, with the existing owner-void and restore e2e tests unchanged.
- [ ] **Step 7: Commit** with `feat: helpers get products and void access from their perms`.

### Task 3: Owner switches in Settings, plus e2e

**Files:**
- Modify: `index.html` (`SettingsSheet` helper rows around line 1979, `TL`)
- Test: `tests/smoke.spec.mjs`

**Interfaces:**
- Consumes: `S.members[uid].perms` (the owner already gets `S.members` live) and `canSee` from Task 2.
- Produces: `setPerm(uid: string, key: 'products'|'void', on: boolean)`, which writes `members/{uid}` `{['perms.' + key]: on}` through `track(...)` with `.catch(fail)`.

- [ ] **Step 1: Write the failing e2e test** `owner gives a helper products and void access`. Reuse the existing two-page helper setup in `smoke.spec.mjs` (owner page plus helper page `h`). Steps:
  - The owner opens Settings and turns on **Products** for the helper.
  - The helper's Stock shows **Add product** without a reload, and the product sheet shows **Cost price**.
  - The owner turns on **Void sales**. The helper opens a cash sale, voids it, and the stock is back.
  - The owner turns **Products** off. **Add product** disappears for the helper.
  - The helper never sees **Load sample store**, **Delete** on customers, or **Add helper**.
- [ ] **Step 2: Run** the test with `npx firebase emulators:exec --project demo-tindahan --only auth,firestore "npx playwright test -g \"products and void access\""`. Expected: FAIL (no switches yet).
- [ ] **Step 3: Implement** two antd `Switch`es with visible labels **Products** and **Void sales** in each helper row (none on the owner row), calling `setPerm`. Add `TL` entries: `'Products': 'Mga produkto'` and `'Void sales': 'Mag-void ng benta'`.
- [ ] **Step 4: Run** `npm run test:e2e`. Expected: all PASS, 27 tests.
- [ ] **Step 5: Commit** with `feat: owner switches for helper products and void access`.
