import { cloudflare } from '@cloudflare/vite-plugin';
import { defineConfig } from 'vite';

// The Expo web export (apps/app/dist) is served as the Worker's static assets.
// BX_PERSIST points local D1/R2 state at a throwaway directory (used by test/local-server.mjs), which
// also holds the .dev.vars to load in place of the developer's own.
const persistEnv: unknown = process.env.BX_PERSIST;
const persistPath = typeof persistEnv === 'string' && persistEnv ? persistEnv : undefined;

export default defineConfig(({ command }) => ({
  publicDir: '../app/dist',
  envDir: persistPath,
  // Its own cache, and so its own Vite lock: the checks can run while `cf dev` is open.
  cacheDir: persistPath && `${persistPath}/vite`,
  define: {
    BX_OFFLINE_AI: JSON.stringify(
      command === 'serve' && !!persistPath && !!process.env.BX_OIDC_ISSUER,
    ),
    // Test-only: point OIDC at a fake issuer (test/local-server.mjs). Empty in real builds → production issuer.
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
