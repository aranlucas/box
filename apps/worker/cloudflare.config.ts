import { bindings, defineConfig } from 'cf/config';
import * as entrypoint from './src/index.ts' with { type: 'cf-worker' };

export default defineConfig({
  worker: {
    // Kept deliberately short: the hostname is printed inside every label's QR code.
    name: 'bx',
    compatibilityDate: '2026-10-23',
    // global_fetch_strictly_public: fetch() to another Worker on this account's workers.dev
    // subdomain (the auth service) is otherwise blocked with error 1042.
    compatibilityFlags: ['nodejs_compat', 'global_fetch_strictly_public'],
    observability: { enabled: true },
    entrypoint,
    assets: {
      notFoundHandling: 'none',
      runWorkerFirst: ['/api/*', '/B/*', '/b/*', '/auth/*'],
    },
    env: {
      ASSETS: bindings.assets(),
      DB: bindings.d1({ id: '52c32efc-6ee3-48d8-8b4e-f41ad071a511', name: 'moving-boxes' }),
      PHOTOS: bindings.r2({ name: 'moving-box-photos' }),
      OPENAI_MODEL: bindings.text('gpt-5.1'),
      OPENAI_API_KEY: bindings.secret(),
      AUTH_CLIENT_ID: bindings.secret(),
      AUTH_CLIENT_SECRET: bindings.secret(),
      AUTH_ALLOWED_SUBS: bindings.secret(),
      BETTER_AUTH_SECRET: bindings.secret(),
      LOGIN_LIMIT: bindings.rateLimit({ namespace: '2002', simple: { limit: 20, period: 60 } }),
      // Box lookups from outside the box's house, per IP: keeps the 40-bit box ids from being guessed.
      BOX_LIMIT: bindings.rateLimit({ namespace: '2003', simple: { limit: 30, period: 60 } }),
    },
  },
});
