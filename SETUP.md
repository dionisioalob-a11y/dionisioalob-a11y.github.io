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

Tests: `npm test` (model functions) and `npm run test:rules` (Firestore rules on the emulator).
