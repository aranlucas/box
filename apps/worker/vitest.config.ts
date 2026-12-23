import { defineConfig } from 'vitest/config';

// Unit tests run in plain Node (WebCrypto + fetch available); no Workers runtime needed.
export default defineConfig({
  // The build-time constants from vite.config.ts, at their production values.
  define: { BX_OFFLINE_AI: 'false', __BX_OIDC_ISSUER__: '""' },
  test: { environment: 'node', include: ['test/**/*.test.ts'] },
});
