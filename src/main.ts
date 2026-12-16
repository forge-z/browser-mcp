import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { bearerAuth, requireToken } from './auth.ts';
import { BrowserSession } from './browser.ts';
import { createMcpServer } from './mcp.ts';
import { parseVault } from './vault.ts';

const token = requireToken(process.env.MCP_AUTH_TOKEN, 'MCP_AUTH_TOKEN');
const authenticated = bearerAuth(token);
const browser = new BrowserSession(requireToken(process.env.TOKEN, 'TOKEN'), parseVault(process.env.LOGIN_VAULT), token);

async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
  if (req.url !== '/mcp') {
    res.writeHead(404).end();
    return;
  }
  if (req.headers.origin !== undefined) {
    res.writeHead(403).end();
    return;
  }
  if (!authenticated(req.headers.authorization)) {
    res.writeHead(401, { 'WWW-Authenticate': 'Bearer' }).end();
    return;
  }
  if (req.method !== 'POST') {
    res.writeHead(405, { Allow: 'POST' }).end();
    return;
  }

  const mcp = createMcpServer(browser);
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  res.once('close', () => { void mcp.close().catch(() => {}); });
  await mcp.connect(transport);
  await transport.handleRequest(req, res);
}

createServer((req, res) => {
  void handle(req, res).catch(() => {
    if (res.headersSent) res.destroy();
    else res.writeHead(500).end();
  });
}).listen(8080, '0.0.0.0', () => console.log('Browser MCP listening on port 8080'));
