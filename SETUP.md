# Tindahan setup

Done once for the whole app, not per store.

## Firebase

1. **Create the project.** In the [Firebase console](https://console.firebase.google.com), add a project
   (for example `tindahan`). Google Analytics is not needed.
2. **Firestore.** Build > Firestore Database > Create database, production mode, region
   `asia-southeast1` (Singapore) or the closest one.
3. **Sign-in providers.** Build > Authentication > Get started > Sign-in method. Enable:
   - **Google.** Pick a support email.
   - **Apple.** Needs an Apple Developer account: create a Services ID and a key for
     "Sign in with Apple", and paste the Services ID, Team ID, Key ID and private key into Firebase.
     The button is hidden until then: set `APPLE_SIGNIN = true` next to `CONFIG` in `index.html` once
     Apple is enabled. It must be on before an App Store release (Apple guideline 4.8).
     Add the Firebase redirect URL (`https://<project-id>.firebaseapp.com/__/auth/handler`) to the
     Services ID's return URLs.
   - **Email/Password**, then turn on **Email link (passwordless sign-in)** inside it.
4. **Authorized domains.** Authentication > Settings > Authorized domains: add the GitHub Pages host
   (for example `<user>.github.io`). `localhost` is there by default.
5. **Web app config.** Project settings > General > Your apps > add a Web app. Copy the
   `firebaseConfig` values into the `CONFIG` object at the top of the app script in `index.html`
   (`apiKey`, `authDomain`, `projectId`, `appId`). These values are public; the rules protect the data.
6. **Deploy the rules.** From the repo root:

   ```
   npm install
   npx firebase login
   npx firebase deploy --only firestore:rules --project tindahan-ph-app
   ```

   Deploy again whenever `firestore.rules` changes.

## Deploy (Firebase Hosting)

The app is served from **https://tindahan-ph-app.web.app**. To publish a change, push to `main`. CI runs the model,
rules and browser tests, and only if they pass deploys hosting + `firestore.rules` (job `firebase`). Its `deploy` job
publishes the redirect from the old address (`dionisioalob-a11y.github.io`, files in `redirect/`), whose service worker
clears the old cached app.

`npm run deploy` still deploys from your own computer (no tests run first; prefer the push).

`scripts/build-site.mjs` copies only the app files (`index.html`, `sw.js`, `manifest.json`, `privacy.html`, icons,
`.well-known/assetlinks.json`). When adding a file the app needs, add it there **and** to `FILES` in `sw.js`.

### CI deploy key (once)

The `firebase` job signs in with a service account key stored in the GitHub secret `FIREBASE_SERVICE_ACCOUNT`.

1. Google Cloud console (project `tindahan-ph-app`) > IAM & Admin > Service accounts > Create: name `github-deploy`.
   Roles: **Firebase Hosting Admin**, **Firebase Rules Admin**, **API Keys Viewer**, **Service Usage Consumer**.
   If a deploy later fails with a permission error, add the role the error names.
2. Open the account > Keys > Add key > JSON. A file downloads.
3. Store it and delete the file:

   ```
   gh secret set FIREBASE_SERVICE_ACCOUNT < path/to/key.json
   rm path/to/key.json
   ```

Until the secret is set, the `firebase` job fails with "Secret FIREBASE_SERVICE_ACCOUNT is missing"; the tests and the
redirect still run. To revoke CI deploys, delete the key in the console.

## Run locally against the emulators

```
npx firebase emulators:start --project demo-tindahan
npx http-server -p 8000
```

Open `http://localhost:8000`. On `localhost` the app talks to the Auth emulator (port 9099) and the
Firestore emulator (port 8080) under the project id `demo-tindahan`, so nothing touches the real project. The Auth emulator shows a fake
Google/Apple sign-in page, and email sign-in links are printed in the emulator's log.

Offline use needs the app opened once online. The service worker also runs on `localhost`.

Tests: `npm test` (model functions), `npm run test:rules` (Firestore rules on the emulator) and
`npm run test:e2e` (the real app in a browser against the emulators: sales, void, utang, offline, reload,
laptop layout, Escape, translation, restore). First time: `npx playwright install chromium`.

## App Check (abuse limits)

App Check makes Firestore accept calls only from the real app.

1. **Web, reCAPTCHA v3** (free, works on the Spark plan). At https://www.google.com/recaptcha/admin/create
   create a key: type **Score based (v3)**, domains `tindahan-ph-app.web.app` and `tindahan-ph-app.firebaseapp.com`.
   Then Firebase console > Build > App Check > Apps > the web app > **reCAPTCHA** (not Enterprise): paste the
   **secret** key. Paste the **site** key into `SITE_KEY` next to `CONFIG` in `index.html` and deploy.
   Until then App Check stays off. The badge is hidden by CSS; the sign-in screen shows Google's required notice instead.
2. Register the Android app with **Play Integrity** and the iOS app with **App Attest**.
3. Watch the App Check metrics for a few days, then turn on **Enforce** for Cloud Firestore and Authentication.
4. **Budget alerts.** Google Cloud console > Billing > Budgets & alerts: create a budget for the project
   with email alerts at 50%, 90% and 100%.

## Placeholders to fill in

| Placeholder | Where | Value |
|---|---|---|
| App host | `android/twa-manifest.json` | `tindahan-ph-app.web.app` (Firebase Hosting), app at the root `/` |
| `privacy@example.com` | `privacy.html` | your real contact email |
| `REPLACE_WITH_SHA256_FINGERPRINT` | `.well-known/assetlinks.json` | see Android below |

## Android app (Google Play, Trusted Web Activity)

1. Install: `npm i -g @bubblewrap/cli`. Needs JDK 17 and the Android SDK (Bubblewrap offers to download them).
2. After the site is deployed, check the config: `npx @bubblewrap/cli validate --url https://tindahan-ph-app.web.app/`.
3. From the `android/` folder: `bubblewrap init --manifest https://tindahan-ph-app.web.app/manifest.json` (or edit
   `twa-manifest.json` and run `bubblewrap update`), then `bubblewrap build`. It makes a signing key
   (`android.keystore`, never commit it) and produces `app-release-bundle.aab`.
4. Fingerprint. With Play App Signing, take the SHA-256 from Play Console > Setup > App signing
   (the **app signing key** certificate). For a local test build, run `bubblewrap fingerprint`.
   Put it in `.well-known/assetlinks.json`.
5. **Host root.** Android reads `https://tindahan-ph-app.web.app/.well-known/assetlinks.json`; `npm run deploy` publishes it.
6. Play Console > Create app, upload the `.aab` to an internal testing track first, then production.
   Privacy policy URL: `https://tindahan-ph-app.web.app/privacy.html`.

**Play Data safety answers.**
- Data collected: Personal info (name, email), and App activity / Other user-generated content (store records, customer names, phone numbers, debts).
- Collected for: App functionality and Account management. Not for advertising, analytics or personalization.
- Shared with third parties: No (Google Firebase acts as our processor).
- Encrypted in transit: Yes.
- Users can request deletion: Yes, in the app (Settings > Delete my account) and by email. Deletion URL: the privacy page.

## iPhone app (App Store, Capacitor)

The iPhone app bundles the web files (Apple guideline 4.2), so **every web fix needs a new App Store
build** to reach iPhone-app users. Web and Android users get fixes on their next open.

Needs a Mac with Xcode and CocoaPods (`sudo gem install cocoapods`), or a cloud Mac build service.
The `ios/` Xcode project is in the repo, made on Windows without `pod install`.

1. Firebase console > Project settings > Add app > iOS. Bundle ID `ph.tindahan.app`. Download
   `GoogleService-Info.plist` and add it in Xcode to `ios/App/App` (drag into the App group, tick
   "Copy items if needed" and the App target). Never commit it to a public repo.
2. Google sign-in: open `GoogleService-Info.plist`, copy `REVERSED_CLIENT_ID`. In Xcode > App target >
   Info > URL Types, add a URL type with that value as the URL Scheme.
3. Sign in with Apple: in Xcode > App target > Signing & Capabilities, pick your team and add the
   **Sign in with Apple** capability. In the Apple Developer site, the App ID `ph.tindahan.app` must have
   Sign in with Apple enabled (Xcode does this with automatic signing).
4. App Check: Signing & Capabilities > add **App Attest**; set its environment to `production` in
   `App.entitlements` for release builds. Register the iOS app with App Attest in Firebase (App Check
   step 2 above). Native App Check stays off until `CONFIG` in `index.html` is filled in.
5. Build: `npm install`, then `npm run build:ios`. It copies the app into `www/` with the Firebase SDK
   downloaded locally (no gstatic URLs), then syncs it into `ios/` and runs `pod install`.
   `ios/App/Podfile` must keep the line
   `pod 'CapacitorFirebaseAuthentication/Google', :path => '../../node_modules/@capacitor-firebase/authentication'`
   under "Add your Pods here", or Google sign-in is not compiled in. If `ios/` is ever lost, run
   `npx cap add ios && npm run build:ios`, re-add that Podfile line and redo steps 1 to 4.
6. `npx cap open ios`. Test on a simulator, then on a real iPhone: Google and Apple sign-in, sell
   offline and close the app then reopen online (it syncs), and Delete my account.
7. Product > Archive, then Distribute App > App Store Connect. In App Store Connect create the app,
   add the build to TestFlight first, then submit. Privacy policy URL: `https://tindahan-ph-app.web.app/privacy.html`.

**App Store privacy labels.**
- Data linked to the user: Contact info (name, email address), User content (store records, customer
  names, phone numbers, debts), Identifiers (user ID).
- Used for: App functionality. Not used for tracking, advertising or analytics. Nothing is sold.
- Account deletion: in the app (Settings > Delete my account).
