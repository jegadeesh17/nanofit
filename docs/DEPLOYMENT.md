# Deployment

NanoFit is a static Vite build hosted on Firebase Hosting. The owner's Firebase project is `nanofit-870fe`, and its default Hosting site is https://nanofit-870fe.web.app. The Firebase config in `.firebaserc` names this project as `default`, and it is the only project the repository knows about ([ADR-0003](DECISIONS.md#adr-0003-firebase-hosting-on-the-spark-plan-with-app-check), [ADR-0011](DECISIONS.md#adr-0011-develop-on-a-temporary-hackathon-project-deploy-on-the-owners-project)).

## Prerequisites

- Node.js 20.19+ or 22.12+, and `npm ci` run once in the project.
- A `.env` file in the project root with the production values. Its variable names are listed under [Environment variables](#environment-variables). Never commit `.env`.
- In the Firebase console for `nanofit-870fe`: App Check is registered for the web app with the reCAPTCHA Enterprise provider ([ADR-0013](DECISIONS.md#adr-0013-app-check-uses-the-recaptcha-enterprise-provider)), enforcement is on for Firebase AI Logic, and the score-based Enterprise website key lists the domains `localhost`, `nanofit-870fe.web.app` and `nanofit-870fe.firebaseapp.com`. Enterprise keys have a public site key only, with no secret key.
- You are logged in to the Firebase CLI: `npx firebase-tools login`. This is interactive and only you can do it.

## Build

```sh
npm run build
node scripts/check-dist.mjs
```

`npm run build` type-checks and runs a production `vite build`, which reads `.env`. `check-dist.mjs` fails if `dist/` contains the fake transport marker, the App Check debug token setting or its value, or the temporary project's id. Do not deploy a `dist/` built with `npm run build:fake`.

## Smoke run on the owner's project

Before every deploy, run the app against the owner's project:

```sh
npm run dev
```

Open the address Vite prints (`http://localhost:5173` by default) in desktop Chrome with Gemini Nano available. Run one bundled exact-match sample live. Check that both the on-device and the cloud side return answers, and that no App Check (`config`) banner appears. This step is manual and only you can do it.

## Deploy

```sh
npm run build
node scripts/check-dist.mjs
npx firebase-tools deploy --only hosting --project default
```

The deploy uploads `dist/` to the `nanofit-870fe` Hosting site. The `firebase.json` file ignores dotfiles, `node_modules` and itself.

## Post-deploy check

1. Open https://nanofit-870fe.web.app/ and run one live sample. This exercises the reCAPTCHA Enterprise path on the hosted domain. Confirm no App Check banner appears.
2. Open https://nanofit-870fe.web.app/?step=results and confirm the results screen loads through the single-page rewrite.
3. Check the headers from a terminal:

```sh
curl -s -o /dev/null -D - https://nanofit-870fe.web.app/ | grep -i -E '^(HTTP|cache-control)'
curl -s -o /dev/null -D - https://nanofit-870fe.web.app/assets/<hashed-file>.js | grep -i -E '^(HTTP|cache-control)'
curl -s -o /dev/null -w '%{http_code}\n' https://nanofit-870fe.web.app/anything
```

Expected: `/` returns `Cache-Control: no-cache`; a file under `/assets/` returns `Cache-Control: public, max-age=31536000, immutable`; the deep path returns `200`. Use a real file name from the deployed `dist/assets/` folder.

The local hosting emulator applies rewrites but not the `headers` rules in `firebase.json`, so the cache headers can only be checked on the hosted address.

## Local hosting check (no deploy)

```sh
npm run build
npx firebase-tools serve --only hosting --port 5193
```

Serve `dist/` locally on port 5193 to check the rewrites. Stop the server with Ctrl+C when you are done.

## Rollback

Firebase Hosting keeps the release history. In the Firebase console, open Hosting for `nanofit-870fe`, open Release history, choose the last good release, and roll back to it. This changes only static files.

To redeploy an older build instead, check out the earlier commit in a separate worktree, run `npm run build` and `npx firebase-tools deploy --only hosting --project default` from there.

## Environment variables

Set these in `.env` for the production build. Names only; the values come from the Firebase console, and `VITE_RECAPTCHA_SITE_KEY` is the reCAPTCHA Enterprise site key from Google Cloud console > Security > reCAPTCHA.

- `VITE_FIREBASE_API_KEY`
- `VITE_FIREBASE_AUTH_DOMAIN`
- `VITE_FIREBASE_PROJECT_ID`
- `VITE_FIREBASE_APP_ID`
- `VITE_FIREBASE_MESSAGING_SENDER_ID`
- `VITE_FIREBASE_STORAGE_BUCKET`
- `VITE_RECAPTCHA_SITE_KEY`

Do not set `VITE_APPCHECK_DEBUG_TOKEN` for a production build. The debug token is for localhost only, and `check-dist.mjs` fails the build if it reaches `dist/`.
