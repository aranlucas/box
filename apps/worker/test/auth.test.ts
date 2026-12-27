import { expect, test, describe } from 'vitest';
import { ISSUER } from '../src/auth/upstream-auth.ts';
import { loginOrigin, s256, safeReturnPath } from '../src/util.ts';
test('only the registered web alias can change the login origin', () => {
  expect(loginOrigin('https://bx.lucasarango.space/auth/login')).toBe(
    'https://bx.lucasarango.space',
  );
  expect(loginOrigin('https://bx.lucasarango.space.example/auth/login')).toBe(
    'https://bx.aranlucas.workers.dev',
  );
});

describe('safeReturnPath', () => {
  test('keeps same-origin paths', () => expect(safeReturnPath('/b/X')).toBe('/b/X'));
  test('rejects protocol-relative URLs', () => expect(safeReturnPath('//evil.com')).toBe('/'));
  test('rejects a protocol-relative return even on this host', () =>
    expect(safeReturnPath('//bx.aranlucas.workers.dev/b/X')).toBe('/'));
  test('rejects absolute URLs', () => expect(safeReturnPath('https://evil.com')).toBe('/'));
  test('rejects backslash tricks', () => expect(safeReturnPath('/\\evil.com')).toBe('/'));
  test('defaults when missing', () => expect(safeReturnPath(undefined)).toBe('/'));
  test('rejects tab-smuggled protocol-relative URLs', () =>
    expect(safeReturnPath('/\t/evil.com')).toBe('/'));
  test('rejects newline-smuggled protocol-relative URLs', () =>
    expect(safeReturnPath('/\n/evil.com')).toBe('/'));
  test('rejects paths that normalize to protocol-relative', () =>
    expect(safeReturnPath('/a/..//evil.com')).toBe('/'));
  test('rejects dot-segment tricks that normalize to //', () =>
    expect(safeReturnPath('/./%2e/..//evil.com')).toBe('/'));
  test('keeps query and hash', () =>
    expect(safeReturnPath('/invite/abc?x=1#y')).toBe('/invite/abc?x=1#y'));
});

test('s256 matches the RFC 7636 test vector', async () => {
  expect(await s256('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk')).toBe(
    'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM',
  );
});

test('trusts only the shared Auth issuer', () => {
  expect(ISSUER).toBe('https://auth.aranlucas.workers.dev/api/auth');
});
