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
   npx firebase deploy --only firestore:rules --project <project-id>
   ```

   Deploy again whenever `firestore.rules` changes.

## Run locally against the emulators

```
npx firebase emulators:start --project demo-tindahan
npx http-server -p 8000
```

Open `http://localhost:8000`. On `localhost` the app talks to the Auth emulator (port 9099) and the
Firestore emulator (port 8080) under the project id `demo-tindahan`, so nothing touches the real project. The Auth emulator shows a fake
Google/Apple sign-in page, and email sign-in links are printed in the emulator's log.

Offline use needs the app opened once online. The service worker also runs on `localhost`.

Tests: `npm test` (model functions) and `npm run test:rules` (Firestore rules on the emulator).

## App Check (abuse limits)

App Check makes Firestore accept calls only from the real app.

1. Firebase console > Build > App Check > Apps. Register the web app with **reCAPTCHA Enterprise**
   (create the key in Google Cloud > Security > reCAPTCHA, type Website, add the GitHub Pages host).
   Paste the site key into `SITE_KEY` next to `CONFIG` in `index.html`. Until then App Check stays off.
2. Register the Android app with **Play Integrity** and the iOS app with **App Attest**.
3. Watch the App Check metrics for a few days, then turn on **Enforce** for Cloud Firestore and Authentication.
4. **Budget alerts.** Google Cloud console > Billing > Budgets & alerts: create a budget for the project
   with email alerts at 50%, 90% and 100%.

## Placeholders to fill in

| Placeholder | Where | Value |
|---|---|---|
| `YOUR_GITHUB_USER.github.io` | `android/twa-manifest.json` | your GitHub Pages host. The app is assumed at `/Tindahan/`; if the path differs, change `startUrl` and the URLs there |
| `privacy@example.com` | `privacy.html` | your real contact email |
| `REPLACE_WITH_SHA256_FINGERPRINT` | `.well-known/assetlinks.json` | see Android below |

## Android app (Google Play, Trusted Web Activity)

1. Install: `npm i -g @bubblewrap/cli`. Needs JDK 17 and the Android SDK (Bubblewrap offers to download them).
2. After the site is deployed, check the config: `npx @bubblewrap/cli validate --url https://<host>/Tindahan/`.
3. From the `android/` folder: `bubblewrap init --manifest https://<host>/Tindahan/manifest.json` (or edit
   `twa-manifest.json` and run `bubblewrap update`), then `bubblewrap build`. It makes a signing key
   (`android.keystore`, never commit it) and produces `app-release-bundle.aab`.
4. Fingerprint. With Play App Signing, take the SHA-256 from Play Console > Setup > App signing
   (the **app signing key** certificate). For a local test build, run `bubblewrap fingerprint`.
   Put it in `.well-known/assetlinks.json`.
5. **Host root.** Android reads `https://<host>/.well-known/assetlinks.json` at the host root. On a project
   page (`<user>.github.io/Tindahan/`) that file must be published from the `<user>.github.io` repository,
   not from this one. A custom domain pointing at this repo avoids the split.
6. Play Console > Create app, upload the `.aab` to an internal testing track first, then production.
   Privacy policy URL: `https://<host>/Tindahan/privacy.html`.

**Play Data safety answers.**
- Data collected: Personal info (name, email), and App activity / Other user-generated content (store records, customer names, phone numbers, debts).
- Collected for: App functionality and Account management. Not for advertising, analytics or personalization.
- Shared with third parties: No (Google Firebase acts as our processor).
- Encrypted in transit: Yes.
- Users can request deletion: Yes, in the app (Settings > Delete my account) and by email. Deletion URL: the privacy page.
