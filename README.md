<div align="center">
  <img src="apps/app/assets/images/icon.png" width="92" height="92" alt="">
  <h1>Box</h1>
  <p><strong>Photograph what you pack. Find it when you unpack.</strong></p>
  <p><a href="https://bx.aranlucas.workers.dev">Open the web app</a> · <a href="https://github.com/aranlucas/box/releases/latest">Download for Android</a></p>
</div>

Box turns a photo of an open moving box into a searchable inventory and a printable QR label. Pack with your household, then find the right box without opening every carton.

## From packing to unpacking

| Step           | What to do                                                                                                                            |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| **Photograph** | Tap **New box** and take a photo. Review the suggested title and item list, then assign a room.                                       |
| **Label**      | Print a numbered QR label on a **Phomemo D30** and stick it on the carton.                                                            |
| **Find**       | Search for an item, a phrase like “baking supplies,” or a box number like `#14`. Scan a label with any phone camera to open that box. |

<img src="assets/example-label.png" width="320" height="96" alt="Example QR label for box 14, Kitchen Glassware">

## Set up your household

1. Open Box on the web or install the APK from [GitHub Releases](https://github.com/aranlucas/box/releases). Android may ask you to allow installs from your browser. If you installed Box 1.8.0 or earlier, uninstall it first: newer releases are signed with a different key, so Android won't update them in place. Your boxes stay on the server.
2. Sign in. To join an existing house, open an invite link from its owner. Sign in before viewing the house name, inviter or invitation status.
3. Turn on the D30 and choose **Settings → Connect printer** in the Android app or in Chrome with Web Bluetooth.

One device can share the printer with the whole house, including iPhones running Box in Safari. Leave Box open on the connected device while it shares. Other members can choose **Print label via** that device.

Creating, searching, editing, and printing require house membership. Public box links no longer grant access. Printed box and bag QR codes keep their URLs. Sign in with shared Auth to return to the scanned label. Only house members can read the contents, notes or photos, including direct photo URLs. Anyone with a shared Auth account can sign in, but sees no house until a house owner invites them. To add a reader, the operator provisions them in the auth repo with `pnpm run create-user user@example.test "Name"`, then a house owner invites them. Search ranks keyword matches first and uses embeddings from [ZeroRouter](https://zerorouter.fly.dev) for related results. Box sends search queries, titles, rooms, and item names to ZeroRouter for semantic search and caches the box embeddings in D1.

## Configure sign-in

For a new deployment, create a confidential Box web client in [Auth’s operator console](https://auth.aranlucas.workers.dev/account/operator) with the authorization code grant, HTTP Basic, scopes `openid profile email`, and only `https://bx.aranlucas.workers.dev/api/auth/callback/sidequest` as the callback. Logout is local. Android uses the same Worker client. The app receives a one-time code at `boxes://auth` and proves possession of its verifier to obtain a signed Better Auth bearer token.

Set Worker secrets `AUTH_CLIENT_ID`, `AUTH_CLIENT_SECRET` and a fresh `BETTER_AUTH_SECRET` (generate with `openssl rand -hex 32`). Missing configuration blocks sign-in. Shared Auth decides who has an account, and house membership decides what each person sees. Removing someone from a house blocks their access to it on the next request. There is no public registration or development login.

For existing deployments, follow the [Better Auth upgrade](#better-auth-upgrade-migrations-0005-and-0006). **Everyone signs in again once.** Pending sign-ins and native codes expire at cutover. Existing Box users, house memberships and inventory stay intact because the Sidequest account ID matches `users.auth_sub`. No identity conversion is needed.

## Develop locally

Use the Node version pinned in [`.nvmrc`](.nvmrc) and the pnpm version pinned in [`package.json`](package.json). Install dependencies, prepare local D1, and serve the web export from the Worker so the app and its API share an origin.

```sh
pnpm install
pnpm --filter @box/worker migrate:local
pnpm build:web
pnpm --filter @box/worker exec cf dev -- --port 8788
```

Open [http://localhost:8788](http://localhost:8788). Rebuild the web export after app changes. Local HTTP is for the shell and mock integration tests only. The shared client requires the registered HTTPS callback.

| Command                                  | Runs                                                                            |
| ---------------------------------------- | ------------------------------------------------------------------------------- |
| `pnpm check:ci`                          | Everything CI checks except the Android build. Run it before a task is done     |
| `pnpm check`                             | The quick part of it: lint, formatting check, type checks, and unit tests       |
| `pnpm --filter @box/app check:expo`      | Expo dependency checks and Expo Doctor                                          |
| `pnpm --filter @box/worker test:api`     | HTTP integration checks with isolated local D1/R2 and a fake OIDC service       |
| `pnpm --filter @box/worker test:browser` | The main journey through the web export in Chromium, on the same local services |

The browser journey needs Playwright's Chromium: run `pnpm --filter @box/worker exec playwright install --only-shell chromium` once. To run the API or browser checks by themselves, run `pnpm build:web` first to export the app. They load the test credentials in `apps/worker/test/dev.vars` and ignore your own `apps/worker/.dev.vars`. Never deploy the fixture. The checks exercise the real Worker callback, D1 sessions and Android exchange.

<details>
<summary>Android development and release builds</summary>

With the Worker on port 8788 and an Android emulator running:

```sh
EXPO_PUBLIC_API_URL=http://10.0.2.2:8788 pnpm --filter @box/app android
```

Build a release APK with `pnpm --filter @box/app build:android`. The APK lands at `apps/app/android/app/build/outputs/apk/release/app-release.apk`. For an ARM64-only build, set `ORG_GRADLE_PROJECT_reactNativeArchitectures=arm64-v8a`.

The native app defaults to `https://bx.aranlucas.workers.dev`. Set `EXPO_PUBLIC_API_URL` at build time to use another Worker. When testing against a local API, set `EXPO_PUBLIC_PUBLIC_ORIGIN` to a reachable public origin if you need to scan printed labels. Local and CI builds are signed with the Expo template's public debug key, so treat them as test builds. Published releases are signed with Box's production key; see [CI and releases](#ci-and-releases). Android won't install a test build over a release, or a release over a test build. Uninstall the other one first, which clears the phone's sign-in and saved settings, or test on another device or an emulator.

</details>

## Project layout

| Path                               | Responsibility                                                                                             |
| ---------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| [`apps/app`](apps/app)             | Expo Router screens, box photos, and Bluetooth printing on Android and the web                             |
| [`apps/worker`](apps/worker)       | Hono API on Cloudflare Workers, with D1 for inventory, R2 for photos, and the Vercel AI SDK for ZeroRouter |
| [`packages/api`](packages/api)     | Shared API types                                                                                           |
| [`packages/label`](packages/label) | QR layout, bitmap font, D30 raster encoding, and Web Bluetooth transport                                   |

See the [D30 protocol notes](docs/superpowers/specs/2026-11-18-moving-box-tracker-design.md) for the printer commands and label geometry.

<details>
<summary>Deployment and release automation</summary>

### Cloudflare Workers

The production Worker is `bx`. Its short hostname is encoded in printed labels. Cloudflare Workers Builds uses `main` and the repository root, with `pnpm check && pnpm build:web` as the build command and `pnpm --filter @box/worker run deploy:ci` as the deploy command. Workers Builds never applies D1 migrations. `deploy:ci` runs `db:check:remote` first, which stops the deploy if production D1 has unapplied migrations or the check can't reach D1. Apply them with `pnpm --filter @box/worker migrate`, then retry the build.

#### Better Auth upgrade (migrations 0005 and 0006)

A database last migrated before 2.0 has two pending migrations. Apply both, then deploy straight away. **Everyone signs in again once.** Users, houses and inventory are kept. Signed-in use is down from the migration until the new Worker is live, usually a few minutes.

- [Migration 0005](apps/worker/migrations/0005_bags.sql) adds bags. It is additive. Workers built from 1.8.0 onward already query `bags` and `items.bag_id`, so without it they fail to open or search boxes. Applying 0005 on its own is safe at any time.
- [Migration 0006](apps/worker/migrations/0006_better_auth.sql) replaces the old session, pending sign-in and native code tables with the Better Auth schema. The previous Worker stops signing people in once it runs, and the new Worker requires it.

Workers Builds does not apply D1 migrations, and `deploy:ci` holds the deploy until they are applied. Apply them, then retry the build.

1. On the production client, add `https://bx.aranlucas.workers.dev/api/auth/callback/sidequest`. Set the Worker secrets `AUTH_CLIENT_ID`, `AUTH_CLIENT_SECRET` and `BETTER_AUTH_SECRET`.
2. Record a D1 Time Travel bookmark with `cf d1 time-travel get-bookmark <database ID>`, using the ID in the `migrate` script of [`apps/worker/package.json`](apps/worker/package.json).
3. Run `pnpm --filter @box/worker migrate`. It applies 0005 and then 0006. Check that `d1_migrations` lists both.
4. Deploy at once: retry the latest Workers Build for `main`, or run `pnpm build:web` followed by `pnpm --filter @box/worker exec cf deploy --no-provision`.
5. Sign in on web and Android and open an existing house. Then remove the old `/auth/callback` from the client.

To roll back, restore D1 with `cf d1 time-travel restore <database ID> --bookmark <bookmark>` and redeploy the earlier Worker version that matches it. If you already removed the old callback, add it back. **Rolling back only the Worker is insufficient**, because the old Worker cannot use the 0006 schema.

#### Routine deployments

For a manual deployment, sign in to `cf` and run:

```sh
pnpm --filter @box/worker migrate
pnpm build:web
pnpm --filter @box/worker exec cf deploy --secrets-file .dev.vars
```

A single deployment can briefly mix HTML and asset requests across versions while Cloudflare updates its edge locations. To keep the current and next releases compatible during the switch, use [Cloudflare's staged rollout for static assets](https://developers.cloudflare.com/workers/versions-and-deployments/version-skew/#plan-for-related-requests):

1. Keep a copy of the live Expo export and build the next export separately.
2. Stage the live export in `apps/app/dist` and add the next export's hashed files from `_expo/` and `assets/`. Keep the live `index.html` and deploy with `pnpm --filter @box/worker exec cf deploy --no-provision`.
3. Allow that deployment to propagate, then stage the next export in `apps/app/dist`, keeping the live release's hashed files alongside it. Deploy again with the same command. Use this overlapping build for rollbacks while pages from both releases may be open.

Treat these as two separate deployments. The default Workers Builds command runs a single deployment per push, so run the staged releases separately from automatic builds.

For your own deployment, create a D1 database and R2 bucket. Update [`cloudflare.config.ts`](apps/worker/cloudflare.config.ts) with your Worker and bindings, and point the migration scripts at your D1 database. Set your public origin in the Worker and native app, configure the OIDC issuer and callback, and provision the Worker secrets `AUTH_CLIENT_ID`, `AUTH_CLIENT_SECRET`, `BETTER_AUTH_SECRET` and `ZEROROUTER_API_KEY`.

After the first sign-in, seed the first owner in D1 by inserting a row into `members` with `house_id='HOME0000'`, the signed-in account’s `users.id` as `user_id`, `role='owner'`, and the current Unix time in milliseconds as `created_at`.

### CI and releases

[CI](.github/workflows/ci.yml) runs `pnpm check:ci` and builds an ARM64 Android APK. Workers Builds runs `pnpm check`, so keep that one free of browser needs. Use [Conventional Commits](https://www.conventionalcommits.org/) for PR titles because the squash commit drives [Release Please](https://github.com/googleapis/release-please). An app feature or fix starts a release PR that updates the app version, Android version code, and changelog. Merging that PR tags the release and attaches `box-vX.Y.Z-arm64.apk`.

[Release](.github/workflows/release.yml) builds the APK, then a separate job re-signs it with the production key and checks the certificate before attaching it. The keystore and its password are secrets in the `android-release` environment, which only `main` can use, so pull request workflows and the Gradle build never see them. The production certificate (`CN=Box`) has this SHA-256 fingerprint:

```text
E7:CE:AD:01:49:0D:58:1A:03:2F:06:B5:50:18:AF:09:10:DE:89:98:9C:E1:6E:A4:54:C8:08:81:4F:53:D2:E0
```

Check a downloaded APK with `apksigner verify --print-certs box-vX.Y.Z-arm64.apk` from the Android SDK build tools. Releases up to v1.8.0 used the public Android debug key, so Android won't update them in place: uninstall the old app first.

Keep an offline backup of the keystore and its password. If they are lost, later releases can't update installed copies. If they leak, generate a new key, replace the environment secrets and the fingerprint in `release.yml`, and ask everyone to reinstall.

</details>
