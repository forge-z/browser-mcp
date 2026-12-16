import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import type { BrowserSession } from './browser.ts';

const response = (text: string, isError = false): CallToolResult => ({
  content: [{ type: 'text', text }],
  isError,
});

export function createMcpServer(browser: BrowserSession): McpServer {
  const server = new McpServer({ name: 'browser-mcp', version: '1.0.0' });
  const selector = z.string().min(1);
  const run = (operation: () => Promise<CallToolResult>) =>
    browser.run(operation).catch(() => response('Browser operation failed.', true));

  server.registerTool('navigate', {
    description: 'Navigate the active page to an HTTP(S) URL.',
    inputSchema: { url: z.url({ protocol: /^https?$/ }) },
  }, ({ url }) => run(async () => {
    await browser.navigate(url);
    return response('Navigated.');
  }));

  server.registerTool('click', {
    description: 'Click an element on the active page.',
    inputSchema: { selector },
  }, ({ selector }) => run(async () => {
    await browser.click(selector);
    return response('Clicked.');
  }));

  server.registerTool('type', {
    description: 'Replace the contents of an editable field with ordinary text. Use fill_login for vault credentials.',
    inputSchema: { selector, text: z.string() },
  }, ({ selector, text }) => run(async () => {
    await browser.type(selector, text);
    return response('Filled.');
  }));

  server.registerTool('snapshot', {
    description: 'Read the current URL and visible page text (up to 16,000 characters).',
  }, () => run(async () => response(await browser.snapshot())));

  server.registerTool('screenshot', {
    description: 'Capture the visible viewport as PNG. Unavailable after vault fill until a new browser connection.',
  }, () => run(async () => {
    const png = await browser.screenshot();
    if (!png) return response('Screenshots are disabled after a vault fill on this browser connection.', true);
    return { content: [{ type: 'image', mimeType: 'image/png', data: png.toString('base64') }] };
  }));

  server.registerTool('fill_login', {
    description: 'Fill vault credentials in main-frame inputs on an allowed domain without submitting the form.',
    inputSchema: {
      site: z.string().min(1),
      usernameSelector: selector,
      passwordSelector: selector,
      totpSelector: selector.optional(),
    },
  }, (args) => run(async () => {
    const result = await browser.fillLogin(args.site, {
      username: args.usernameSelector,
      password: args.passwordSelector,
      totp: args.totpSelector,
    });
    switch (result) {
      case 'filled': return response('Filled login fields.');
      case 'unknown': return response('Unknown vault entry.', true);
      case 'domain': return response('Active page domain is not allowed for this vault entry.', true);
      case 'totp': return response('No TOTP configured for this vault entry.', true);
      case 'fields': return response('Active page changed or the selectors did not match separate editable inputs.', true);
    }
  }));

  return server;
}
