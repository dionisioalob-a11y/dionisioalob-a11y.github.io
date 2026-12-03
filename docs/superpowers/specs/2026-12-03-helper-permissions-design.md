# Per-helper access switches: design

Date: 2026-12-03. Project: Tindahan (single-file app `index.html`, Firestore rules `firestore.rules`, tests in `tests/`).

## Intent

The owner has one trusted helper who needs to add, edit and delete products (and enter cost prices), and to void sales. Other helpers keep today's limited access. The owner turns these powers on or off per helper.

## Goals

- In Settings → Helpers, each helper row has two switches, off by default:
  - **Products**: add, edit and delete products; see cost price, profit and stock value at cost.
  - **Void sales**: void any sale, cash, GCash or utang, with the same Void button and popup the owner has.
- The server rules enforce each switch. The screen gating alone is not enough.
- A change takes effect on the helper's phone live, with no reload, because the app already listens to the helper's own member doc ([index.html:1432](index.html)).

## Non-goals

- No switches for `delete` (customers and utang entries) or `manage` (backup, restore, reset, sample, store name, helpers). Both stay owner-only.
- No co-owner and no change of owner.
- No real hiding of cost from helpers without the Products switch. Product docs are readable by every member today. That stays as is.

## Anti-goals

- A helper must never be able to turn their own switches on.
- A helper without a switch must not gain any new write power.
- The owner's own flows (restore, migration, void) must not change behavior.

## Approaches considered

- **A. Two switches per helper (chosen).** Flexible, about the same cost as B.
- B. One "Trusted helper" switch for both powers. Rejected: you can't grant one power without the other.
- C. A helper asks and the owner approves each void. Rejected: voids wait for the owner, about twice the work, and the helper is already trusted.

The user picked A.

## Data

`stores/{sid}/members/{uid}` gains an optional field `perms: {products: bool, void: bool}`. A missing field or key means off. Only the owner writes it, and only on helper docs.

## Server rules (`firestore.rules`)

- New helper: `perm(sid, k)` is true when `isMember(sid)` and `get(memberDoc(sid)).data.get('perms', {}).get(k, false) == true`.
- **members update** (new rule; there is no update rule today): allowed if `isOwner(sid)`, `resource.data.role == 'helper'`, only `perms` changes, and `perms` is a map whose keys are only `products` and `void`, each a bool.
- **products**: create, update and delete are allowed for `isOwner(sid) || perm(sid, 'products')`, with `prodOk()` as today. Stock-only updates by any member stay allowed.
- **sales update** (void): allowed for the owner as today. Also allowed for `perm(sid, 'void')` when only `voided` and `vt` change, the new `voided == true`, and the sale was not voided before. That keeps today's "voided once" guarantee.
- **entries delete**: allowed for the owner as today. Also allowed for `perm(sid, 'void')` when the entry exists, has a `sale` field, and that sale is voided in this same batch (`getAfter(sale).voided == true` and `get(sale).voided != true`).
- **customers update**: also allowed for `perm(sid, 'void')` when only `bal`, `lastEntry` and a new field `vEntry` change, the new `bal` is at most the old one (`resource.data.get('bal', 0)`, for customers not yet migrated), `lastEntry` is unchanged or set to null, **and the batch is a real void of this customer's sale**. `vEntry` names one entry this batch deletes: it existed before (`exists`), is gone after (`!existsAfter`), its `cust == id`, and its `sale` is voided in this same batch. (Builder's call: `vEntry` versus another way to tie the write to the void.)
  - `custOk` keys gain `vEntry`; `A.voidSale` ([index.html:1131](index.html)) sets it, for the owner too, so one code path; backup and restore carry it like any other customer field.
  - **Known gap, accepted by the user:** rules can't sum the deleted entries' amounts. A helper with Void must lower the balance by exactly the entry amount for sales whose entry id is the sale id (all the app's own sales, and the only kind helpers can create). Only on older sales with several entries could they lower it by more, and only while voiding a real utang sale of that customer. They can never raise it.
- The void batch's product stock increments already pass the stock-only rule.

## App (`index.html`)

- `S.perms` is set from the helper's own member doc in the listener at line 1432 (`d.data().perms || {}`). It is `{}` for the owner and is reset on leaving the store.
- `canSee` ([index.html:1068](index.html)) becomes: owner → true; `productEdit` and `cost` → `S.perms.products`; `void` → `S.perms.void`; `delete` and `manage` → false. The existing `canSee(...)` call sites then work unchanged: Stock (Add product, Edit), the product sheet (cost field, Delete product), the Report (profit, stock value), and the sale sheet (Void). One exception: the empty-Stock screen ([index.html:1559-1561](index.html)) gates **Load sample store** with `productEdit`. Change that button to `canSee('manage')`, because loading the sample store is owner-only.
- Settings → Helpers: each helper row in the members list gets two labelled antd `Switch`es, "Products" and "Void sales", writing `members/{uid}.perms.<key>`. Owner rows get none. A flip saves at once, with no extra popup, because it is instant to undo. If the save fails, the existing `fail` handler shows a message.
- Tagalog strings go into `TL` for the switch labels and any new message.
- When the owner switches a power off while the helper has queued offline writes that need it, those writes are refused on sync with the existing generic failure path. No new handling.

## Tests

- `tests/rules.test.mjs`: for each switch, test off → fails and on → succeeds for product create, edit and delete, sale void, entry delete in a void batch, and customer balance decrease in a void batch. Also: a helper can't raise a balance via the void path; a helper with Void can't lower a balance without voiding that customer's sale in the same batch; a helper with Void can't delete an entry that isn't part of a sale voided in the batch; a helper can't write their own `perms`; the owner can't set `perms` on the owner doc; unknown `perms` keys are refused.
- `tests/smoke.spec.mjs`: the owner turns Products on for a helper, and the helper sees Add product and the cost field without a reload. The owner turns Void on, and the helper voids a cash sale and the stock returns.

## Not included

- Recording who voided a sale ("voided by"). Voids keep storing only `voided` and `vt`.

## Left to the builder

- Check that a helper's void batch stays within Firestore's limit of `get()` calls per request when a sale has several utang entries.

- The exact layout of the two switches in the helper row on a phone (390px) and on a wide screen.
- Rule function names and where the tests go inside the existing files.
