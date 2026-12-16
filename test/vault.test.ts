import assert from 'node:assert/strict';
import test from 'node:test';
import { allowedDomain } from '../src/browser.ts';
import { decodeBase32, parseVault, redact, totp } from '../src/vault.ts';

test('loads named credentials and normalizes exact hostnames', () => {
  const entries = parseVault('{"portal":{"username":"me","password":"test-password","domains":["Login.Example.test"],"totpSecret":"MZXW6==="}}');
  assert.deepEqual(entries.get('portal'), {
    username: 'me', password: 'test-password', domains: ['login.example.test'], totpSecret: 'MZXW6===',
  });
  assert.equal(parseVault().size, 0);
});

test('rejects malformed vault configuration without disclosing contents', () => {
  const entry = { username: 'user', password: 'test-password', domains: ['login.example.test'] };
  for (const input of ['{oops', JSON.stringify({ portal: { ...entry, domains: [] } }),
    JSON.stringify({ portal: { ...entry, domains: ['https://login.example.test'] } }),
    JSON.stringify({ portal: { ...entry, totpSecret: 'invalid !' } })]) {
    assert.throws(() => parseVault(input), { message: 'Invalid LOGIN_VAULT configuration' });
  }
});

test('authorizes exact HTTP(S) hostnames rather than suffixes or URL credentials', () => {
  const domains = ['login.example.test', 'example.net'];
  assert.equal(allowedDomain('https://LOGIN.EXAMPLE.TEST:8443/form', domains), true);
  assert.equal(allowedDomain('http://example.net/form', domains), true);
  for (const url of ['about:blank', 'invalid', 'ftp://example.net', 'https://sub.example.net',
    'https://notexample.net', 'https://example.net.evil.test', 'https://example.net@evil.test']) {
    assert.equal(allowedDomain(url, domains), false);
  }
});

test('redacts overlapping and literal secret values', () => {
  assert.equal(redact('al e+s alice 123456 e+s', ['alice', 'al', 'e+s', '123456', '']),
    '[redacted] [redacted] [redacted] [redacted] [redacted]');
});

test('generates six-digit SHA-1 TOTP from RFC 6238 test timestamps', () => {
  const key = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
  assert.equal(decodeBase32('mzxw6===').toString(), 'foo');
  assert.equal(totp(key, 59_000), '287082');
  assert.equal(totp(key, 1_111_111_109_000), '081804');
  assert.equal(totp(key, 20_000_000_000_000), '353130');
});
