# Tindahan: shared store data on Firebase

Date: 2026-12-01
Status: draft, waiting for owner approval

## Intent

Tindahan is a single-file PWA (`index.html`, hosted on GitHub Pages) for running a sari-sari
store: selling, stock, utang and reports. Today, cloud sync works only when the page runs inside
Claude (`window.claude.use('db')`). On GitHub Pages every phone keeps its own records.

The owner and their helpers each sell from their own phones (Android, iPhone, any browser).
They need **one shared set of records** that every phone sees, that keeps working offline, and
that limits what helpers can do.

It is a **public app**: any sari-sari store owner can install it from the stores or the web link
and create their own store. All stores live in one Firebase project run by the app's operator
(the person commissioning this work). Each store's records are visible only to its members.

## Goals

- One store's records are shared live across the owner's and the helpers' phones on any platform.
- Selling keeps working offline. Changes sync when the phone is back online, including after
  the app is closed and reopened.
- Real sign-in replaces the fake on-screen OTP.
- Two roles: **owner** and **helper**. The limits are enforced by Firestore security rules on
  the server, not only by hiding buttons.
- Two phones selling at the same time never lose a sale, a stock change or an utang entry.
- Listed in the **Google Play Store** and the **Apple App Store**, as well as installable from the
  web link. All three run the same app code and share the same data.

## Non-goals

- The customer side (customers checking their utang by code or phone) is out of this version.
  See "Customer side" below.
- More than one store per account. A person belongs to exactly one store.
- Running inside Claude. The `window.claude` code path is removed.
- A downloadable desktop program. Computers use the browser or the browser's "install app".
- A separate native codebase. The store apps wrap the same web app.

## Anti-goals (a failure even if it works)

- A helper can void a sale, change a price, delete records, wipe the store, or add helpers,
  even by modifying the app or calling Firestore directly.
- Two phones selling at once lose a sale or miscount stock.
- The app stops working for a day without internet.
- A member of one store can read or change another store's records.
- One abusive or buggy account runs up the operator's Firebase bill without a warning.

## Constraints

- It stays one `index.html` plus `sw.js`, `manifest.json` and icons on GitHub Pages. No build step.
- The UI (React + antd + htm, already inlined) and its look stay. Users should not have to relearn
  the screens.
- Firebase cost: the free plan (Spark) is 50,000 reads and 20,000 writes per day for the whole
  project, shared by all stores. It is fine for launch and a handful of stores. As stores join,
  the project moves to pay-as-you-go (Blaze, about $0.06 per 100,000 reads and $0.18 per 100,000
  writes), paid by the operator. A store with a few hundred sales a day and 2–4 phones should cost
  well under $1 a month. Budget alerts are set on day one.
- Personal data of other people's customers (names, phone numbers, debts) is stored. The
  Philippine Data Privacy Act (RA 10173) applies. The privacy policy, account deletion and
  per-store isolation cover the basics. A legal review is the operator's job, not the builder's.
- Firebase web config goes into `index.html`. That is normal: it is public and protected by the rules.
- Philippine users on prepaid data and weak signal. Keep first load small and cache everything.

## Approaches considered

1. **Firebase (Firestore + Firebase Auth), chosen.** The app's current calls
   (`doc().get/set/delete`, `collection().onSnapshot`, `orderBy`, `limit`) map almost one to one.
   It has a built-in offline cache and an upload queue that survives restarts, so the custom outbox
   and the merge code can be deleted. `FieldValue.increment` works offline and adds up correctly
   across phones. The free plan easily covers one store. Costs: about 300 KB of library code, and
   being tied to Google.
2. **Supabase.** Strong per-role rules on Postgres, but the whole data layer becomes tables,
   offline selling has to be built by hand, and free projects pause after a week of no activity.
   Rejected.
3. **Own server (PocketBase on a VPS).** Full control, but a monthly bill and a server to keep
   patched and backed up. Rejected.

The owner picked 1.

## Decided by the owner

- Users: the owner and helpers, each on their own phone.
- Backend: Firebase.
- Platforms: the web link (any phone or computer) plus Google Play and the Apple App Store.
- Public app: any store owner can sign up and create a store.
- Start fresh: no existing records are moved from the current version.
- Helper role is "sell, but not manage":
  - **Helpers can:** sell (cash, GCash, utang), add a customer at any time (including an earlier
    balance), add or fix a customer's phone number, record utang and payments, adjust stock counts
    with +/−, set a due date and send reminders.
  - **Only the owner can:** void sales, add or edit or delete products (name, price, cost, pack),
    delete customers or utang entries, see profit and cost figures, back up, restore, reset, load
    the sample store, rename the store, and add or remove helpers.

## Design

### Sign-in

- Google sign-in through Firebase Auth. It is free, and every Android phone already has an
  account. (Builder's call: also offer Firebase email-link sign-in for helpers with no Google
  account and for iPhone home-screen installs where the Google popup misbehaves. See Risks.)
- First sign-in with no store: two buttons, "Create my store" (becomes owner, asks for a store
  name) and "Join a store" (asks for a join code).
- The fake phone/OTP screen, the `tindahan-accounts` localStorage accounts and the
  "Store owner / Customer" mode switch are removed.
- "Log out" stays in Settings for everyone.

### Joining and removing helpers

- In Settings the owner taps "Add helper". The app creates an invite with a random 8-character
  code (from `crypto.getRandomValues`, no look-alike characters) that expires after 24 hours,
  and shows the code.
- Invites live at the top level, `invites/{code}` → `{store: sid, expires, by, used}`, so a
  helper can find the store from the code alone.
- The helper signs in, taps "Join a store" and types the code. The app writes their member record
  and marks the invite used, in one batch. The rules allow this only if the invite exists, has not
  expired and has not been used. Invite reads are allowed by exact code only (no listing), so
  codes cannot be browsed.
- Settings lists members (name, email, role). The owner can remove a helper. That deletes the
  member record, and the rules deny the helper's next read or write.
- Known limit: a removed helper's phone still has the records cached locally until they sign out
  or clear the app. Remote wipe is out of scope.

### Data model (Firestore)

```
users/{uid}                    {store: sid}                           // which store this person is in
stores/{sid}                   {name, owner: uid, created}
stores/{sid}/members/{uid}     {role: 'owner'|'helper', name, email, joined, invite?}
invites/{code}                 {store: sid, expires, by: uid, used: uid|null}
stores/{sid}/products/{pid}    {name, price, cost, stock, low, packName, packSize, packPrice}
stores/{sid}/sales/{id}        {t, date: 'YYYY-MM-DD', items[], sub, disc, total, pay, cust,
                                paid, change, ref, by: uid, voided?, vt?}
stores/{sid}/customers/{cid}   {name, phone, due, reminded}
stores/{sid}/entries/{eid}     {cust: cid, t, type: 'start'|'utang'|'bayad', amt, note, via, sale?, by}
```

- **One record per sale and per utang entry**, not one record per day or a list inside the
  customer. Phones only ever create new records, so nothing can overwrite anything else. This
  also lets the rules tell "add a sale" apart from "void a sale".
- **Stock** changes with `FieldValue.increment(-n)` on a sale, `+n` on a void and `±1` on the
  +/− buttons. Typing a new count in the product form (owner only) sets it outright.
- A customer's balance is computed on the phone from their entries, the same as today's `balance()`.
- In memory the app rebuilds today's shapes (`S.days[k].sales`, `S.custs[id].entries`) from these
  collections, so the views change as little as possible.

### What each phone listens to

- `products`, `customers` and `members`: all of them.
- `sales`: `where('t', '>=', start of the day 30 days ago)`. That covers Sales, Report and the
  "last 30 days" texts the app already shows.
- `entries`: all of them (utang history is small). Builder's call: limit this later if it grows.
- Backup reads every sale with a one-off `get()`.

### Offline

- Use Firestore's persistent local cache (IndexedDB, with multi-tab support). Writes made offline
  are queued and survive closing the app.
- The top-bar status pill shows "Saved", "Offline, N waiting" or "Syncing" from Firestore's
  pending-writes state (`hasPendingWrites` / `waitForPendingWrites`), not from the old `OB` outbox.
- The service worker also caches the Firebase SDK files (gstatic) so the app opens offline.
- **First sign-in needs internet.** After that the app opens and sells offline.

### Security rules (`firestore.rules`, new file in the repo)

- A person can read or write `stores/{sid}/**` only if `members/{their uid}` exists.
- `role == 'owner'` is required for: products create/update of anything except `stock`, products
  delete; sales update (void) and delete; customers delete and update of `name`; entries delete;
  invites create/delete; members delete; `stores/{sid}` update.
- Helpers may: create sales (with `by == their uid`, no `voided` field), create customers, create
  entries of any type (with `by == their uid`), update a product's `stock` only, and update a
  customer's `phone`, `due` and `reminded` only.
- Store create: any signed-in user with no store yet (`users/{uid}` has no `store`). The creator
  becomes the owner in the same batch.
- Member create: owner when creating the store; helper only with a valid, unused, unexpired invite.
- `users/{uid}` is readable and writable only by that uid.
- Abuse limits: Firebase App Check (Play Integrity on Android, App Attest on iOS, reCAPTCHA
  Enterprise on the web) so only the real app can call Firestore. The rules cap document sizes
  (for example `items.size() <= 100`, strings ≤ 200 characters). Budget alerts are set in Google
  Cloud billing.
- Known limit: the rules do not check that a sale's total matches its items. A helper could record
  a wrong price. This is accepted for this version.
- Known limit: product `cost` is readable by helpers through Firestore directly. The UI hides it.
  Moving cost to an owner-only record is a later option.

### UI changes

- Helpers do not see: the Report tab's profit, "stock value at cost" and cost fields; the Void
  button; product Add/Edit/Delete; customer and entry delete; and Settings' backup, restore, reset,
  sample, store name and helpers sections.
- Helpers still see the Sell, Sales, Stock (with +/−) and Utang tabs, plus the Report tab without
  cost figures.
- Each sale records who made it (`by`). The receipt shows the seller's name.
- Settings (owner): store name, helpers list with "Add helper" and "Remove", backup, restore,
  sample, reset.

### Existing data, backup and restore

- **Start fresh.** No migration. The old backup formats (`tindahan-2` and the older phone-only
  format) are no longer read. Their code is deleted.
- **Backup (owner)** writes a new format, `tindahan-3`: products, customers, entries and sales
  (each with its id).
- **Restore (owner)** reads `tindahan-3` only, into the owner's current store, keyed by id, with
  batched writes (up to 500 per batch).
- **Builder's call:** backup reads every sale with one `get()`. That grows with history (about
  100,000 reads for a year at 300 sales a day, roughly $0.06 on Blaze). That is acceptable for now.
  If it becomes a problem, add a date-range choice to backup.
- **Reset (owner)** deletes every record in products, sales, customers and entries with batched
  deletes.

### Code that goes away

`connect()`'s `window.claude` path, local mode and its banner, the `OB` outbox, `flush`, `merged`,
`overlay`, `codeDoc`, `publishPhone`, `catalogSoon` and `public/catalog`, the customer view
(`CustomerApp`, codes, phones, `link`/`unlink`), `AuthScreen` with the fake OTP, `ModeSwitch` and
preview mode, and the old-format branches of `restoreData`. Fixes 2–6 from the audit are absorbed: Firestore's cache replaces the localStorage
store, and per-record documents replace the merge logic.

### Store apps (Google Play and Apple App Store)

The web app stays the single source. The store apps are thin wrappers around it.

- **Android (Google Play): Trusted Web Activity (TWA).** A TWA is an Android app that opens the
  hosted web app full screen in Chrome, with no browser bar. It is built with Bubblewrap or
  PWABuilder. Google sign-in, offline use and updates work exactly as on the web, and a web deploy
  updates the app with no store release. It needs `.well-known/assetlinks.json` on the GitHub Pages
  site (already allowed by `_config.yml`, but the file is missing) with the app's package name and
  signing-key fingerprint.
- **iPhone (App Store): Capacitor.** Capacitor is a native iOS shell that ships the app's files
  inside the app and loads them in a web view. Apple rejects apps that only load a remote website
  (guideline 4.2), so the files are bundled, not loaded from GitHub Pages. That means each web
  change needs a new App Store release to reach iPhone-app users. Google's sign-in popup does not
  work inside the iOS web view, so sign-in uses native sign-in through a Capacitor Firebase
  Authentication plugin, which hands the result to the Firebase JS SDK.
- **Sign in with Apple** is added to the sign-in screen (required by Apple guideline 4.8 when
  Google sign-in is offered). It is offered on the web too, so one person can use either app.
- **Delete my account** in Settings, for everyone (required by Apple guideline 5.1.1(v) and by
  Google Play). For a helper, it removes their membership and their sign-in. For the owner, it
  first asks for a backup, then deletes the whole store and every member's access.
- **Privacy policy page** (`privacy.html` on GitHub Pages), plus the Play "Data safety" form and
  the App Store privacy labels: what is stored (name, email, store records) and that nothing is
  sold or tracked.
- **Store listing assets:** icon (have), screenshots for phone sizes, a short description in
  English and Filipino.
- **Service worker:** it stays for the web and the TWA. Inside the Capacitor app the files are
  already local, so the service worker is not registered there (`location.protocol` is
  `capacitor:`).
- **Developer accounts:** Google Play ($25 one time) and the Apple Developer Program ($99 a year),
  both in the owner's name. iOS builds need Xcode on a Mac, or a cloud Mac build service.

### Customer side

Out of this version, as agreed. The customer code shown on a customer's page and the
customer-facing view are removed. Builder's call: keep the removed code findable in this doc's
git history, not behind a flag. A later version can bring it back as a public, read-only page per
customer with a long random link, which would also close audit finding 1.

## Left to the builder

- Firebase SDK version (pin an exact version from the gstatic CDN; the compat build matches the
  current code style) and how it is loaded.
- Exact rules syntax, and a rules test run against the Firebase emulator
  (`@firebase/rules-unit-testing`), kept as a small script with run instructions.
- Whether to add email-link sign-in now (recommended, see Risks).
- Wording of new screens in English and Taglish (add to `TL`).
- A short `SETUP.md` for the operator (done once for the whole app, not per store): create the
  Firebase project, enable Google and Apple sign-in, add the GitHub Pages domain to authorized
  domains, turn on App Check, set budget alerts, paste the config, deploy the rules, and build and
  submit the TWA and Capacitor apps.

## Risks

- **App Store review.** Apple can still reject a wrapped web app as too thin. Offline use, native
  sign-in and Sign in with Apple help. Plan for one rejection round.
- **iPhone app updates lag the web.** Bundled files mean every fix ships through App Store review
  (usually 1–3 days). Android and web users get it on the next open.

- **Google sign-in on iPhone home-screen installs.** Popups and redirects in standalone iOS PWAs
  are unreliable. Email-link sign-in is the fallback. Test on a real iPhone before rollout.
- **Old version keeps running.** Phones still on the current version keep their local records,
  which are not moved. The new version is a fresh start: tell existing users before rollout.
- **Free plan runs out early.** A cold start costs about 4,000 reads per phone (products,
  customers, entries and 30 days of sales). The free plan's 50,000 reads a day are shared by all
  stores, so about 12 cold starts a day across all stores use it up. Plan to switch to Blaze before
  public launch, not after.
- **Operator duties.** Running a public app means answering deletion requests, handling abuse and
  keeping the store listings current. This is a commitment beyond the build.
