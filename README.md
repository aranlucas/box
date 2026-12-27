<div align="center">
  <img src="apps/app/assets/images/icon.png" width="92" height="92" alt="">
  <h1>Box</h1>
  <p><strong>Photograph what you pack. Find it when you unpack.</strong></p>
  <p><a href="https://bx.lucasarango.space">Open the web app</a> · <a href="https://github.com/aranlucas/box/releases/latest">Download for Android</a></p>
</div>

Box turns a photo of an open moving box into a searchable inventory and a printable QR label for a **Phomemo D30**.

![An open moving box packed with books, folded linens and cups.](assets/packing.jpg)

<img src="assets/example-label.png" width="320" height="96" alt="Example QR label for box 14, Kitchen Glassware">

- Printing needs the Android app or Chrome with Web Bluetooth. A connected device can share the printer with the house while Box stays open on it.
- Only house members can read a box, including its photos. A house owner invites people who already have a shared Auth account; the operator creates one in the auth repo with `pnpm run create-user user@example.test "Name"`.
- Box sends search queries, titles, rooms, and item names to [ZeroRouter](https://router.lucasarango.space) for semantic search.

## Develop locally

Use the Node version in [`.nvmrc`](.nvmrc) and the pnpm version in [`package.json`](package.json).

```sh
pnpm install
pnpm --filter @box/worker migrate:local
pnpm build:web                                    # again after app changes
pnpm --filter @box/worker dev -- --port 8788
```

The Worker gets its [secrets](apps/worker/.env.schema) from Infisical, using a login in the maintainer's macOS Keychain. Without that login, set `NO_INFISICAL=true`; photo reading and search then need your own `ZEROROUTER_API_KEY`. Delete any old `apps/worker/.dev.vars`: it replaces these values.

Open [http://localhost:8788](http://localhost:8788). Real sign-in does not work over local HTTP; the tests use a fake sign-in service.

```sh
pnpm --filter @box/worker exec playwright install --only-shell chromium   # once
pnpm check:ci                                     # everything CI checks except the Android build
```

For Android, run `EXPO_PUBLIC_API_URL=http://10.0.2.2:8788 pnpm --filter @box/app android` with an emulator, or build an APK with `pnpm --filter @box/app build:android`. Local and CI builds use the public debug key, so Android won't install one over a release. Uninstalling the other one clears its sign-in and saved settings.

## Deploy

1. Create a D1 database and R2 bucket. Update [`cloudflare.config.ts`](apps/worker/cloudflare.config.ts) with your Worker and bindings. Set the web and native origins in [the Worker](apps/worker/src/util.ts). The [native client](apps/app/src/lib/config.ts) must use the same origin as native sign-in. Point the migration scripts at your database.
2. In [Auth's operator console](https://auth.lucasarango.space/account/operator), create a confidential web client with the authorization code grant, HTTP Basic and scopes `openid profile email`. Register `https://bx.lucasarango.space/api/auth/callback/sidequest` for the web app. Keep `https://bx.aranlucas.workers.dev/api/auth/callback/sidequest` on the same client for Android and older links. Both hosts must stay reachable for labels already in circulation.
3. Set the Worker secrets `AUTH_CLIENT_ID`, `AUTH_CLIENT_SECRET`, `BETTER_AUTH_SECRET` (`openssl rand -hex 32`) and `ZEROROUTER_API_KEY`.
4. After the first sign-in, add the first owner to D1: a `members` row with `house_id='HOME0000'`, that account's `users.id` as `user_id`, `role='owner'`, and the Unix time in milliseconds as `created_at`.

Workers Builds deploys `main` but never applies migrations: `deploy:ci` stops while production D1 has unapplied ones. Record a bookmark with `cf d1 time-travel get-bookmark <database ID>`, run `pnpm --filter @box/worker migrate`, then retry the build. Migration 0006 replaces the sign-in tables, so deploy straight after it; everyone signs in again, and rolling back also means restoring D1 to the bookmark.

## Releases

PR titles use [Conventional Commits](https://www.conventionalcommits.org/); they drive [Release Please](https://github.com/googleapis/release-please). Merging its PR tags the release, and [Release](.github/workflows/release.yml) signs the APK with the production key from the `android-release` environment. Check a download with `apksigner verify --print-certs`; the certificate (`CN=Box`) has this SHA-256 fingerprint:

```text
E7:CE:AD:01:49:0D:58:1A:03:2F:06:B5:50:18:AF:09:10:DE:89:98:9C:E1:6E:A4:54:C8:08:81:4F:53:D2:E0
```

Releases up to v1.8.0 used the debug key, so uninstall those before updating.

Keep an offline backup of the keystore and its password. If they are lost, later releases can't update installed copies. If they leak, generate a new key, replace the environment secrets and the fingerprint in `release.yml`, and ask everyone to reinstall.
