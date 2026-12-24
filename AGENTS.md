# Box

The Expo app is `apps/app` (it has its own `AGENTS.md`); `apps/worker` serves both the API and the web export.

- Run `pnpm check:ci` before declaring any task done (about 40 seconds, no accounts or secrets). Install its browser once per Playwright version: `pnpm --filter @box/worker exec playwright install --only-shell chromium`.
- It does not cover the Android build, iOS, a real printer, the real sign-in service, or AI results: the ZeroRouter key is a dummy, so every photo takes the "AI couldn't read it" path.
- Cloudflare Workers Builds runs `pnpm check` before each production deploy, so `pnpm check` must never need a browser.
- Never run `migrate`, `deploy:ci` or `cf deploy` to test a change: they act on production. Never deploy the test fixture credentials.
- The Worker's short hostname (`bx`) is encoded in printed labels.
