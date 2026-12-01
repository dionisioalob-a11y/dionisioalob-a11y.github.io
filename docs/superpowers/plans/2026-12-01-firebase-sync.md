# Firebase Shared Store Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace Tindahan's Claude-only sync with Firebase so that any store's owner and helpers share one set of records on web, Android (Play Store TWA) and iPhone (App Store Capacitor). Helper limits are enforced by Firestore rules.

**Architecture:** `index.html` keeps its React/antd/htm UI and its in-memory shapes (`S.days`, `S.custs`, `S.products`). A new data layer listens to Firestore collections (`stores/{sid}/products|sales|customers|entries|members`) and rebuilds those shapes with pure model functions. Writes go straight to Firestore. Its persistent cache provides offline use, and `FieldValue.increment` handles stock. The pure model functions live between `/* MODEL:BEGIN */` and `/* MODEL:END */` markers, so Node tests can load them without a build step.

**Tech Stack:** Firebase JS SDK compat build, pinned `10.14.1`, from `https://www.gstatic.com/firebasejs/10.14.1/` (`firebase-app-compat.js`, `firebase-auth-compat.js`, `firebase-firestore-compat.js`, `firebase-app-check-compat.js`). Firestore rules. Node ≥ 18 `node:test`. `firebase-tools` emulator plus `@firebase/rules-unit-testing` (dev only). Bubblewrap (TWA). Capacitor 6 with `@capacitor-firebase/authentication` and `@capacitor-firebase/app-check`.

**Spec:** `docs/superpowers/specs/2026-12-01-firebase-sync-design.md`

## Global Constraints

- The web app stays `index.html` plus `sw.js`, `manifest.json` and icons on GitHub Pages, with no build step for the web. Dev-only files (`package.json`, `tests/`, `firebase.json`, `firestore.rules`, `android/`, `ios/`) may sit in the repo.
- Keep the UI's look and screens. Helpers see Sell, Sales, Stock (+/−), Utang, and Report without cost figures.
- Helpers can: create sales (`by == uid`, no `voided`), create customers, create entries of any type (`by == uid`), update product `stock` only, and update customer `phone`, `due` and `reminded` only.
- Owner only: product create, edit and delete; void sales; delete customers or entries; rename customers; backup, restore, reset and sample; rename the store; add and remove helpers.
- One store per person. Any signed-in user with no store may create one.
- Invite codes: 8 characters from `ABCDEFGHJKMNPQRSTUVWXYZ23456789`, made with `crypto.getRandomValues`, expire 24 h after creation, single use, stored at top-level `invites/{code}` → `{store, expires, by, used}`. Reads by exact code only, with no listing.
- The sales listener uses `where('t', '>=', <start of day 30 days ago>)`. Products, customers, entries and members are listened to in full.
- Backup format `tindahan-3` is the only format restore accepts. The old formats are deleted.
- Batched writes use at most 500 operations per batch.
- Rules cap sizes: `items.size() <= 100`, strings ≤ 200 characters.
- Sign-in: Google and Apple everywhere, plus email link on web and TWA. Native sign-in through the Capacitor plugin on iOS.
- "Delete my account" in Settings for everyone. The owner is asked to back up first, and deleting removes the whole store.
- Every new user-facing English string gets a Taglish entry in `TL`.

## Review Focus

1. **Helper removed while offline with queued writes.** On sync the writes are refused. Expected: a clear message ("You were removed from <store>. N changes were not saved."), then the app returns to the join screen. Nothing is silently lost. → Task 3 handles it; Task 1 has a rules test.
2. **First open with no internet.** Expected: "Connect to the internet to sign in the first time", not an endless spinner. → Task 3.
3. **Invite code typed lowercase, with spaces, expired, used, or wrong.** Expected: lowercase and spaces are accepted, and each failure gets its own message. → Task 2 (`normInvite`) and Task 3.
4. **A user already in a store tries to join or create another.** Expected: blocked with "Leave your current store first". → Task 1 rules test, Task 3 message.
5. **Two phones sell the last item offline.** Stock goes negative. Expected: tiles and "Restock soon" show "Out of stock", never "-1 left", and the owner can set a new count. → Task 2 (`stockLabel`).

---

### Task 1: Repo setup and Firestore rules with tests

**Files:**
- Create: `.gitignore` (`node_modules/`, `ios/App/Pods/`, `android/build/`, `*.keystore`)
- Create: `package.json` (scripts: `test` = `node --test tests/model.test.mjs`, `test:rules` = `firebase emulators:exec --only firestore "node --test tests/rules.test.mjs"`). devDependencies `firebase-tools`, `@firebase/rules-unit-testing`, `firebase@10.14.1`.
- Create: `firebase.json` (`firestore.rules` path, firestore emulator port 8080)
- Create: `firestore.rules`
- Test: `tests/rules.test.mjs`

**Interfaces:**
- Produces: the data paths and field names in spec § Data model, used exactly by Tasks 3–7. Invites: `invites/{code}`. Member doc: `{role, name, email, joined, invite?}`. Users doc: `{store: sid|null}`.

- [ ] **Step 1:** `git init`, then add `.gitignore`, `package.json` and `firebase.json`. Run `npm install`. Expected: it installs with no errors.
- [ ] **Step 2: Write the failing rules tests** in `tests/rules.test.mjs`, using `initializeTestEnvironment`, `assertSucceeds` and `assertFails`. Seed through `withSecurityRulesDisabled`: store `s1` with owner `O`, helper `H`, and stranger `X` (no store). Tests:
  - `owner creates store in one batch` (stores/s2, members/O2 role owner, users/O2 {store:'s2'}) → succeeds. `user with a store cannot create another` (users/O has store) → fails.
  - `stranger cannot read s1 products` → fails. `helper reads s1 products` → succeeds.
  - `helper creates sale with by==H` → succeeds. `with by==O` → fails. `with voided:true` → fails. `with 101 items` → fails.
  - `helper voids sale (update)` → fails. `owner voids sale` → succeeds.
  - `helper updates product stock only (increment)` → succeeds. `helper changes price` → fails. `helper creates product` → fails. `helper deletes product` → fails.
  - `helper creates customer` → succeeds. `helper updates phone/due/reminded` → succeeds. `helper renames customer` → fails. `helper deletes customer` → fails.
  - `helper creates start entry with by==H` → succeeds. `helper deletes entry` → fails. `owner deletes entry` → succeeds.
  - `owner creates invite for s1` → succeeds. `helper creates invite` → fails. `X gets invite by code` → succeeds. `X lists invites` → fails.
  - `X joins with valid invite` (batch: members/X {role:'helper', invite:code}, invite.used=X, users/X {store:'s1'}) → succeeds. Same with an expired invite → fails. With a used invite → fails. As `role:'owner'` → fails. `O2 (owns s2) joins s1 with a valid invite` → fails.
  - `removed helper write` (delete members/H, then H creates sale) → fails.
  - `helper deletes another member` → fails. `owner removes helper` → succeeds.
  - `string field of 201 chars` → fails.
- [ ] **Step 3: Run** `npm run test:rules`. Expected: FAIL (the rules file is empty or deny-all).
- [ ] **Step 4: Write `firestore.rules`** to the Global Constraints and spec § Security rules. Use `diff(...).affectedKeys().hasOnly([...])` for the helper field limits. Use `get()` for the invite's state before the batch and `getAfter()` for `used == request.auth.uid` and the store owner during store creation.
- [ ] **Step 5: Run** `npm run test:rules`. Expected: all PASS.
- [ ] **Step 6: Commit** `feat: firestore rules with owner/helper roles and tests`.

### Task 2: Pure model functions

**Files:**
- Modify: `index.html`. Wrap the existing pure helpers (`r2` … `entryLabel`, currently right after `/* ================= Helpers ================= */`) in `/* MODEL:BEGIN */` … `/* MODEL:END */` and add the new functions inside the markers.
- Create: `tests/load-model.mjs`. It reads `index.html`, takes the text between the markers, and returns `new Function(text + '; return {…names};')()`.
- Test: `tests/model.test.mjs`

**Interfaces (all in the MODEL block, all pure):**
- `daysFromSales(sales: Sale[]) -> {[dayKey]: {date, sales: Sale[] sorted by t, total: number}}`. The day comes from `dayKey(new Date(sale.t))`, and `total` excludes voided sales.
- `custsFromDocs(customers: {id,…}[], entries: {id, cust,…}[]) -> {[cid]: {...customer, entries: Entry[] sorted by t}}`. Entries whose `cust` is unknown are dropped.
- `saleFrom(lines: CartLine[], {pay, cust, paid, ref, disc, uid, t}) -> Sale` with `{id, t, date, items, sub, disc, total, pay, cust, paid, change, ref, by}`. This is today's `checkout` maths moved here.
- `stockLabel(stock: number) -> string`: `'Out of stock'` when `<= 0`, else `` `${stock} left` ``.
- `newInviteCode(rand = crypto.getRandomValues.bind(crypto)) -> string` and `normInvite(s: string) -> string` (uppercase, non-alphabet characters removed).
- `backup3({storeName, products, customers, entries, sales}) -> {format:'tindahan-3', exported, storeName, products, customers, entries, sales}`.
- `parseBackup3(obj) -> {storeName, products, customers, entries, sales}`. Throws `Error('bad')` unless `format === 'tindahan-3'`. Drops items with no `id` (and no `name` for products and customers).
- `chunk(arr: any[], n = 500) -> any[][]`.

- [ ] **Step 1: Write the failing tests** in `tests/model.test.mjs`:
  - `daysFromSales groups by local day and excludes voided from total`: sales at 23:59 and 00:01 land on different keys, and a voided ₱10 sale is not in `total`.
  - `custsFromDocs attaches entries sorted and drops orphans`: balance via `balance()` = utang 120 − bayad 60 = 60.
  - `saleFrom totals`: two lines (2 × ₱16, 1 pack ₱85) with disc 7 give `sub 117, total 110`. Paid 200 gives `change 90`. `by` and `date` are set.
  - `stockLabel`: `stockLabel(-1) === 'Out of stock'`, `stockLabel(0) === 'Out of stock'`, `stockLabel(3) === '3 left'`.
  - `newInviteCode`: length 8, every character in the alphabet, 1000 calls give 1000 unique codes. `normInvite(' abcd 2345 ') === 'ABCD2345'`.
  - `backup3 → parseBackup3 round-trip` deep-equals. `parseBackup3({format:'tindahan-2'})` throws `/bad/`. A product with no name is dropped.
  - `chunk`: 1001 items split into lengths `[500, 500, 1]`.
- [ ] **Step 2: Run** `npm test`. Expected: FAIL ("daysFromSales is not a function" or similar).
- [ ] **Step 3: Implement** the functions above inside the MODEL block.
- [ ] **Step 4: Run** `npm test`. Expected: all PASS.
- [ ] **Step 5: Commit** `feat: pure model functions for Firestore shapes`.

### Task 3: Firebase connection, sign-in, create and join store

**Files:**
- Modify: `index.html`: add the `<script>` tags for the four compat SDK files before the app script. Replace `connect()`, `startSession()`, `logout()`, `AuthScreen` and the `AU`/`tindahan-accounts` code. Delete `window.claude` use, local mode, the `OB` outbox, `flush`, `merged`, `overlay`, `codeDoc`, `persistSoon`/`hydrate`/the cache keys, `CustomerApp`, `codeDocs`/`linked`/`phoneCodes`/`link`/`unlink`/`syncCodeSubs`/`custConnect`, `publishPhone`, `catalogSoon`, `ModeSwitch` and preview mode, plus the `S` fields they use.
- Create: `SETUP.md`, the Firebase part (spec § Left to the builder: project, Google/Apple/email-link providers, authorized domain, config, `firebase deploy --only firestore:rules`).

**Interfaces:**
- Consumes: `daysFromSales`, `custsFromDocs` and `normInvite` (Task 2). Paths from Task 1.
- Produces, used by Tasks 4–7:
  - globals `fs` (Firestore), `auth`, `sid`, `me = {uid, name, email}`, and `S.role: 'owner'|'helper'`;
  - `ref(sub: string) -> DocumentReference` for `stores/${sid}/${sub}`, and `col(name) -> CollectionReference`;
  - `S.pending: number` (count of docs with `metadata.hasPendingWrites` across listeners);
  - `S.members: {[uid]: Member}`, `S.storeName`;
  - `isOwner() -> boolean`.

- [ ] **Step 1:** Initialize: `firebase.initializeApp(CONFIG)` with a placeholder `CONFIG` object at the top of the app script, then `fs.enablePersistence({synchronizeTabs: true})` (ignore `failed-precondition` and `unimplemented`). Point to the emulator when `location.hostname === 'localhost'`.
- [ ] **Step 2:** Build the sign-in screen with Google (`signInWithPopup`; fall back to `signInWithRedirect` on `auth/popup-blocked`), Apple (`new firebase.auth.OAuthProvider('apple.com')`), and email link (`sendSignInLinkToEmail` with continue URL `location.origin + location.pathname`, finishing with `isSignInWithEmailLink`). When `!navigator.onLine` and nobody is signed in, show "Connect to the internet to sign in the first time."
- [ ] **Step 3:** No-store screen:
  - "Create my store": asks for a store name, then one batch writes `stores/{sid}`, `members/{uid}` (role owner) and `users/{uid}`.
  - "Join a store": `normInvite(input)`, then get `invites/{code}`. Messages: missing → "That code doesn't exist"; `expires < now` → "That code has expired. Ask for a new one"; `used` → "That code was already used". If valid, one batch writes the member doc, `invite.used`, and `users/{uid}`.
  - If `users/{uid}.store` is already set, show "Leave your current store first".
- [ ] **Step 4:** Listeners with `{includeMetadataChanges: true}`:
  - `members/{uid}` and `stores/{sid}`, plus `members`;
  - `products`, `customers` and `entries`;
  - `sales` with `where('t','>=', start of the day 30 days ago)`.

  Each listener rebuilds `S.*` through the Task 2 functions and recounts `S.pending`. When the own member doc disappears or gets `permission-denied`: show "You were removed from <store>. N changes were not saved." (N = `S.pending`), set `users/{uid}.store = null`, call `fs.clearPersistence()` after `fs.terminate()`, and go back to the no-store screen.
- [ ] **Step 5:** Top-bar status pill: offline with pending → "Offline, N waiting"; online with pending → "Syncing N…"; otherwise "Saved". Log out (Settings): if `S.pending`, confirm "N changes haven't synced yet. Log out anyway?", then `auth.signOut()`.
- [ ] **Step 6: Verify manually** against the emulator (`npx firebase emulators:start`, serve with `npx http-server -p 8000`, open `http://localhost:8000`):
  - Sign in, create a store, and see the empty Sell screen.
  - In a second browser profile, sign in, join with the code (typed lowercase), and see the same store name.
  - Test the offline first-open message with DevTools offline before sign-in.
- [ ] **Step 7: Run** `npm test`. Expected: PASS, because the MODEL block is intact.
- [ ] **Step 8: Commit** `feat: firebase sign-in, create/join store, live listeners`.

### Task 4: Writes on Firestore and owner/helper UI

**Files:**
- Modify: `index.html`. `W` and `A` now write Firestore directly:
  - `A.checkout` → `col('sales').doc(sale.id).set(saleFrom(...))` plus `ref('products/'+pid).update({stock: increment(-n)})`, and for utang, an entry doc `{cust, t, type:'utang', amt, note, sale, by}`;
  - `A.voidSale` (owner) → sale `update({voided:true, vt})`, `increment(+n)`, and delete the linked entry docs;
  - `A.adj` → `increment(±1)`;
  - `A.saveProduct` (owner) → `set`. Stock is included only when the owner changed it (keep the `stock0` check);
  - `A.addCust` → customer doc, plus a `start` entry when `start > 0`;
  - `A.addEntry`, `A.setDue`, `A.reminded` and `A.setPhone` → entry create or customer update of those fields only;
  - `A.delEntry` and `A.delCust` (owner) → delete. `A.delCust` also deletes that customer's entries in batches (`chunk`);
  - `A.setStoreName` (owner) → `stores/{sid}` update.
- Delete: `dStock`, `gone` and the merge comments from the earlier fixes.
- Write errors: every write promise gets a `.catch` that shows "Not allowed" on `permission-denied`, and otherwise logs the error.

**Interfaces:**
- Consumes: `fs`, `ref`, `col`, `me`, `isOwner()` (Task 3); `saleFrom`, `stockLabel`, `chunk` (Task 2).
- Produces: `canSee(feature: 'void'|'productEdit'|'delete'|'cost'|'manage') -> boolean`, true only for the owner.

- [ ] **Step 1:** Rewire `W`/`A` as listed. Writes must not be `await`ed in click handlers: Firestore applies them locally at once and queues them offline.
- [ ] **Step 2:** Gate the UI with `canSee`:
  - Void button, product Add/Edit/Delete, customer and entry delete, and the customer name field are owner only.
  - Report hides Profit and "Stock value at cost". ProductSheet cost fields are owner only.
  - Settings sections other than Language, Account and Log out are owner only.
- [ ] **Step 3:** Use `stockLabel` in the Sell tile and in "Restock soon" (replaces `st + ' left'`). The receipt shows "Sold by <member name>" from `S.members[sale.by]`.
- [ ] **Step 4: Verify manually** with two emulator profiles (owner, helper):
  - The helper sells 2 while offline and the owner sells 3. Both sales show up and stock drops by 5.
  - The helper sees no Void button. Calling `A.voidSale(id)` from the helper's console shows "Not allowed" and the sale stays unvoided after sync.
  - A helper adds a customer with an earlier balance and fixes the phone; both are allowed.
- [ ] **Step 5: Run** `npm test` and `npm run test:rules`. Expected: PASS.
- [ ] **Step 6: Commit** `feat: firestore writes with increment stock and role-gated UI`.

### Task 5: Helpers, backup, restore, reset, sample, delete account

**Files:**
- Modify: `index.html` (SettingsSheet, `snapshot`, `restoreData`, `resetAll`, `loadSample`, plus a new `deleteAccount`)

**Interfaces:**
- Consumes: Task 3 globals; `backup3`, `parseBackup3`, `chunk`, `newInviteCode` (Task 2).
- Produces: `async function addHelper() -> code`, `removeMember(uid)`, `async function deleteAccount()`.

- [ ] **Step 1: Helpers section (owner).** "Add helper" → `invites/{newInviteCode()}` `{store: sid, expires: now + 24h, by: uid, used: null}`. Show the code large, with a copy button and "Expires in 24 hours". The members list shows name, email and role, with "Remove" on helpers (Popconfirm, then delete `members/{uid}`).
- [ ] **Step 2: Backup.** `snapshot()` = `backup3` of in-memory products, customers and entries, plus all sales from one `col('sales').get()`. The download path stays as it is today. **Restore** = `parseBackup3`, then batched `set`s in `chunk(…, 500)`; on failure keep the "That file is not a Tindahan backup" message. **Reset** = batched deletes of every doc in products, sales, customers and entries (sales via `get()`). **Sample** writes through the same batch path.
- [ ] **Step 3: Delete my account** (Settings, for everyone; Popconfirm with "This can't be undone").
  - Helper: delete `members/{uid}` and `users/{uid}`, then `auth.currentUser.delete()`.
  - Owner: first offer "Save backup file", then Reset's batched deletes, delete invites from `where('by','==',uid)`, then the members, `stores/{sid}`, `users/{uid}`, and `currentUser.delete()`.
  - On `auth/requires-recent-login`: sign in again, then retry.
- [ ] **Step 4: Verify manually** (emulator):
  - The owner adds a helper, the helper joins, and the owner removes them. The helper's screen shows the removal message.
  - Backup → reset → restore brings the same counts back.
  - Delete account as the owner. The helper then sees the removal message on their next open.
- [ ] **Step 5: Run** `npm test` and `npm run test:rules`. Expected: PASS.
- [ ] **Step 6: Commit** `feat: helpers, tindahan-3 backup/restore, reset, delete account`.

### Task 6: Offline shell, App Check, privacy page, Android TWA

**Files:**
- Modify: `sw.js`. Change `CACHE` to `'tindahan-v2'`, add the four gstatic SDK URLs to `FILES`, and cache-first `www.gstatic.com/firebasejs/` like the fonts. Do not register the service worker when `location.protocol === 'capacitor:'` (`index.html` registration line).
- Modify: `index.html`. App Check: `firebase.appCheck().activate(new firebase.appCheck.ReCaptchaEnterpriseProvider(SITE_KEY), true)` on the web, skipped under `capacitor:`. Add a footer link to `privacy.html` on the sign-in screen.
- Create: `privacy.html`: what is stored (name, email, store records, customers' names, phones and debts), that nothing is sold or tracked, how to delete your account, and a contact placeholder. Same tokens and styles as `index.html`.
- Create: `.well-known/assetlinks.json` (package `ph.tindahan.app`, placeholder `sha256_cert_fingerprints`).
- Create: `android/twa-manifest.json` (Bubblewrap; host = GitHub Pages host, start URL `/`, theme `#0f5c4d`, icons from `manifest.json`).
- Modify: `SETUP.md`: App Check providers, budget alerts, Bubblewrap build and upload, fingerprint into `assetlinks.json`, Play Data safety answers.

- [ ] **Step 1:** Make the `sw.js` and App Check changes.
- [ ] **Step 2: Verify:** load once online, then go offline in DevTools and reload. Expected: the app opens and selling works, the pill shows "Offline, 1 waiting", and it syncs after going back online.
- [ ] **Step 3:** Add `privacy.html`, `assetlinks.json` and `twa-manifest.json`. Run `npx @bubblewrap/cli validate --url <pages url>` after deploy. Expected: no errors.
- [ ] **Step 4: Commit** `feat: offline SDK caching, App Check, privacy page, Android TWA`.

### Task 7: iPhone app (Capacitor)

**Files:**
- Create: `ios/` (from `npx cap add ios`), `capacitor.config.json` (`appId: 'ph.tindahan.app'`, `appName: 'Tindahan'`, `webDir: 'www'`)
- Create: `scripts/build-www.mjs`, which copies `index.html`, `manifest.json`, the icons and `privacy.html` into `www/`, and downloads the four pinned SDK files into `www/firebasejs/` with the `<script src>` rewritten to local paths, so the app is fully bundled (Apple 4.2).
- Modify: `package.json`: dependencies `@capacitor/core@6`, `@capacitor/ios@6`, `@capacitor-firebase/authentication@6`, `@capacitor-firebase/app-check@6`; script `build:ios` = `node scripts/build-www.mjs && npx cap sync ios`.
- Modify: `index.html`. Under `window.Capacitor?.isNativePlatform()`, sign in with `Capacitor.Plugins.FirebaseAuthentication.signInWithGoogle({skipNativeAuth: true})` and `signInWithApple({skipNativeAuth: true})`, then `auth.signInWithCredential(...)` with the returned `idToken` (for Apple, also the `nonce`). Hide email link there. App Check goes through the `@capacitor-firebase/app-check` App Attest provider.
- Modify: `SETUP.md`: the iOS app in the Firebase console, `GoogleService-Info.plist`, enabling the Sign in with Apple capability, `npm run build:ios`, Xcode archive (or cloud Mac build), App Store privacy labels, and the release note that every web fix needs a new App Store build.

- [ ] **Step 1:** Write `build-www.mjs` and the config. Run `npm run build:ios`. Expected: `www/index.html` loads the SDK from `firebasejs/` with no gstatic URLs (`grep -c gstatic www/index.html` → `0`).
- [ ] **Step 2:** Add the native sign-in branch.
- [ ] **Step 3: Verify on an iPhone simulator, and on a real device before submission:**
  - Google and Apple sign-in both work.
  - Sell offline and close the app; after reopening online it syncs.
  - Delete account works.
- [ ] **Step 4: Commit** `feat: Capacitor iOS app with native sign-in`.
