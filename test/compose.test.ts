import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import test from 'node:test';

const cwd = new URL('../', import.meta.url);
const env: NodeJS.ProcessEnv = { ...process.env, COMPOSE_DISABLE_ENV_FILE: '1' };
delete env.SERVICE_PASSWORD_64_BROWSERLESS;
delete env.SERVICE_PASSWORD_64_MCP;
delete env.LOGIN_VAULT;

const composeAvailable = spawnSync('docker', ['compose', 'version'], { cwd }).status === 0;

function config(tokens: NodeJS.ProcessEnv = {}) {
  const result = spawnSync('docker', ['compose', '-f', 'docker-compose.yaml', 'config', '--format', 'json'], {
    cwd, env: { ...env, ...tokens }, encoding: 'utf8',
  });
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout).services;
}

test('Compose resolves the build configuration without runtime tokens', { skip: !composeAvailable }, () => {
  const services = config();
  assert.equal(services.browserless.environment.TOKEN, '');
  assert.equal(services['browser-mcp'].environment.TOKEN, '');
  assert.equal(services['browser-mcp'].environment.MCP_AUTH_TOKEN, '');
});

test('Compose shares the Browserless token and sets a separate MCP token', { skip: !composeAvailable }, () => {
  const services = config({
    SERVICE_PASSWORD_64_BROWSERLESS: 'test-browserless',
    SERVICE_PASSWORD_64_MCP: 'test-mcp',
  });
  assert.equal(services.browserless.environment.TOKEN, 'test-browserless');
  assert.equal(services['browser-mcp'].environment.TOKEN, 'test-browserless');
  assert.equal(services['browser-mcp'].environment.MCP_AUTH_TOKEN, 'test-mcp');
});

test('Compose exposes the MCP container port without publishing either service on the host', { skip: !composeAvailable }, () => {
  const services = config();
  assert.deepEqual(services['browser-mcp'].expose, ['8080']);
  assert.equal(services['browser-mcp'].ports, undefined);
  assert.equal(services.browserless.ports, undefined);
});
