# Box

A pnpm workspace: the Expo app (`apps/app`, which has its own `AGENTS.md`), the Cloudflare Worker that serves the API and the web export (`apps/worker`), and shared packages (`packages/*`). `README.md` covers setup, deploys and releases.

## Check your work

```sh
pnpm install --frozen-lockfile
pnpm --filter @box/worker exec playwright install --only-shell chromium # once per Playwright version
pnpm check
```

`pnpm check` is what CI runs, and takes about 40 seconds: lint, formatting, types, unit tests (including the D1 migrations), Expo SDK versions, the web export, then the Worker's API and one journey through the web app in Chromium, both against a local D1, R2 and sign-in service. It needs no accounts or secrets, and never reads or changes `apps/worker/.dev.vars`.

It does not cover the Android build (CI does that separately), iOS, a real printer, the real sign-in service, or AI results: the OpenAI key is a dummy, so every photo takes the "AI couldn't read it" path.

Never run `migrate`, `deploy:ci` or `cf deploy` to test a change: they act on production.
