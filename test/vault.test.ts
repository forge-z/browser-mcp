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
  for (const [input, message] of [
    ['{oops', 'LOGIN_VAULT is not valid JSON or base64-encoded JSON'],
    [JSON.stringify({ portal: { ...entry, domains: [] } }), 'LOGIN_VAULT entry #1.domains: expected a nonempty list of hostnames'],
    [JSON.stringify({ portal: { ...entry, domains: ['https://login.example.test'] } }), 'LOGIN_VAULT entry #1.domains[0]: expected a hostname only, not a URL'],
    [JSON.stringify({ portal: { ...entry, totpSecret: 'invalid !' } }), 'LOGIN_VAULT entry #1.totpSecret: invalid Base32 secret'],
  ]) {
    assert.throws(() => parseVault(input), { message });
  }
});

test('loads raw or base64 JSON with one layer of accidental quotes', () => {
  const entry = { username: 'user@example.test', password: `são$'"` + '\\', domains: ['login.example.test'] };
  const json = JSON.stringify({ portal: entry });
  const base64 = Buffer.from(json).toString('base64');
  for (const input of [
    json, `  ${json} \n`, `'${json}'`, `"${json}"`, JSON.stringify(json),
    base64, base64.replace(/=+$/, ''), `'${base64}'`, JSON.stringify(base64),
  ]) {
    assert.deepEqual(parseVault(input).get('portal'), entry);
  }
  assert.equal(parseVault(' \n ').size, 0);
  assert.throws(() => parseVault(JSON.stringify(JSON.stringify(json))), {
    message: 'LOGIN_VAULT must be a JSON object keyed by site name',
  });
});

test('distinguishes invalid decoded JSON from an invalid credential schema', () => {
  const invalidJson = Buffer.from('not valid JSON').toString('base64');
  const invalidUtf8 = Buffer.from([0x22, 0xff, 0x22]).toString('base64');
  for (const input of [invalidJson, invalidUtf8]) {
    assert.throws(() => parseVault(input), { message: 'LOGIN_VAULT base64 value must decode to valid UTF-8 JSON' });
  }
  assert.throws(() => parseVault('e31='), { message: 'LOGIN_VAULT is not valid JSON or base64-encoded JSON' });

  const entry = { username: 'synthetic-user', password: 'synthetic-password', domains: ['login.example.test'], totpSecret: 'synthetic-invalid-totp' };
  const encode = (data: unknown) => Buffer.from(JSON.stringify(data)).toString('base64');
  assert.throws(() => parseVault(encode({ portal: entry })), {
    message: 'LOGIN_VAULT entry #1.totpSecret: invalid Base32 secret',
  });
  assert.throws(() => parseVault(encode({ portal: { ...entry, [entry.password]: entry.username } })), {
    message: 'LOGIN_VAULT entry #1: contains an unrecognized field',
  });
  assert.throws(() => parseVault(encode({ [entry.username + '@invalid']: entry })), {
    message: 'LOGIN_VAULT contains an invalid site name; use letters, digits, underscores or hyphens',
  });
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
