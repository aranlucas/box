import { expect, test, describe } from 'vitest';
import { allowed, ISSUER } from '../src/auth/upstream-auth.ts';
import { s256, safeReturnPath } from '../src/util.ts';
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

test('only exact, explicitly configured subjects are accepted', () => {
  expect(ISSUER).toBe('https://auth.aranlucas.workers.dev/api/auth');
  expect(allowed(undefined, 'alice')).toBe(false);
  expect(allowed(' , ', '')).toBe(false);
  expect(allowed('alice,bob', 'ali')).toBe(false);
  expect(allowed('alice, bob', 'bob')).toBe(true);
});
