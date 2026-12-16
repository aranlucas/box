import { decodeJwt, decodeProtectedHeader } from 'jose';
import { genericOAuth } from 'better-auth/plugins';

declare const __BX_OIDC_ISSUER__: string;
export const ISSUER = __BX_OIDC_ISSUER__ || 'https://auth.aranlucas.workers.dev/api/auth';
export const PROVIDER = 'sidequest';
const scopes = ['openid', 'profile', 'email'];

export function allowed(list: string | undefined, sub: string) {
  return !!sub && !!list?.split(',').some((value) => value.trim() === sub);
}

export function upstream(clientId: string, clientSecret: string, list: string) {
  return genericOAuth({
    config: [
      {
        providerId: PROVIDER,
        clientId,
        clientSecret,
        authentication: 'basic',
        discoveryUrl: `${ISSUER}/.well-known/openid-configuration`,
        scopes,
        pkce: true,
        requireIdTokenVerification: true,
        disableProviderLogout: true,
        overrideUserInfo: true,
        async getUserInfo(tokens) {
          // Better Auth verifies signature, audience, expiry and nonce before this hook.
          // Also constrain the verified token independently of advertised discovery values.
          if (
            !tokens.idToken ||
            !tokens.accessToken ||
            !scopes.every((scope) => tokens.scopes?.includes(scope))
          ) {
            return null;
          }
          const { iss, sub, exp } = decodeJwt(tokens.idToken);
          if (
            iss !== ISSUER ||
            decodeProtectedHeader(tokens.idToken).alg !== 'RS256' ||
            typeof exp !== 'number' ||
            exp <= Date.now() / 1000 ||
            typeof sub !== 'string' ||
            !allowed(list, sub)
          ) {
            return null;
          }
          const response = await fetch(`${ISSUER}/oauth2/userinfo`, {
            headers: { Authorization: `Bearer ${tokens.accessToken}` },
            redirect: 'manual',
          });
          if (!response.ok) {
            return null;
          }
          const profile = await response.json<Record<string, unknown>>();
          if (profile.sub !== sub) {
            return null;
          }
          return {
            sub,
            name: (typeof profile.name === 'string' && profile.name) || sub,
            email:
              (typeof profile.email === 'string' && profile.email) ||
              `${sub}@users.sidequest.invalid`,
            emailVerified: !!profile.email && profile.email_verified === true,
          };
        },
      },
    ],
  });
}
