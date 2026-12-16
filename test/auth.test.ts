import assert from 'node:assert/strict';
import test from 'node:test';
import { bearerAuth, requireToken } from '../src/auth.ts';

test('requires a token without whitespace', () => {
  assert.throws(() => requireToken(undefined, 'MCP_AUTH_TOKEN'), /MCP_AUTH_TOKEN/);
  assert.throws(() => requireToken('abc def', 'MCP_AUTH_TOKEN'), /MCP_AUTH_TOKEN/);
  assert.equal(requireToken('abc', 'MCP_AUTH_TOKEN'), 'abc');
});

test('accepts only the matching Bearer token', () => {
  const check = bearerAuth('test-token');
  assert.equal(check('Bearer test-token'), true);
  assert.equal(check('bearer test-token'), true);
  for (const header of [undefined, 'test-token', 'Basic test-token', 'Bearer test-toke', 'Bearer test-tokeN', 'Bearer test-token ']) {
    assert.equal(check(header), false);
  }
});
