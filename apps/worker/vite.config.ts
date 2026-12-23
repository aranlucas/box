import { cloudflare } from '@cloudflare/vite-plugin';
import { defineConfig } from 'vite';

// The Expo web export (apps/app/dist) is served as the Worker's static assets.
// BX_PERSIST points local D1/R2 state at a throwaway directory (used by test/api-check.mjs), which
// also holds the .dev.vars to load in place of the developer's own.
const persistEnv: unknown = process.env.BX_PERSIST;
const persistPath = typeof persistEnv === 'string' && persistEnv ? persistEnv : undefined;

export default defineConfig(({ command }) => ({
  publicDir: '../app/dist',
  envDir: persistPath,
  define: {
    // Test-only: point OIDC at a fake issuer (test/api-check.mjs). Empty in real builds → production issuer.
    __BX_OIDC_ISSUER__: JSON.stringify(
      command === 'serve' ? (process.env.BX_OIDC_ISSUER ?? '') : '',
    ),
  },
  plugins: [
    cloudflare({
      persistState: persistPath ? { path: persistPath } : true,
    }),
  ],
}));
