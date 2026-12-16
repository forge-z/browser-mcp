import { chromium, type Browser, type BrowserContext, type Page } from 'playwright-core';
import { type Credential, redact, totp } from './vault.ts';

export type LoginSelectors = { username: string; password: string; totp?: string };
type Field = { selector: string; value: string };

export function allowedDomain(url: string, domains: string[]): boolean {
  if (!URL.canParse(url)) return false;
  const { protocol, hostname } = new URL(url);
  return (protocol === 'https:' || protocol === 'http:') && domains.includes(hostname);
}

function fillAllowedDocument({ domains, fields }: { domains: string[]; fields: Field[] }) {
  if (!['https:', 'http:'].includes(location.protocol) || !domains.includes(location.hostname)) return false;
  const inputs = fields.map(({ selector }) => document.querySelector(selector));
  if (inputs.some((input) => !(input instanceof HTMLInputElement) || input.disabled || input.readOnly)) return false;
  if (new Set(inputs).size !== inputs.length) return false;
  const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
  if (!setValue) return false;
  for (const [index, input] of inputs.entries()) {
    setValue.call(input, fields[index].value);
    input!.dispatchEvent(new Event('input', { bubbles: true }));
  }
  return true;
}

export class BrowserSession {
  private browser?: Browser;
  private context?: BrowserContext;
  private page?: Page;
  private canScreenshot = true;
  private pending = Promise.resolve();
  private readonly secrets: Set<string>;
  private readonly token: string;
  private readonly vault: Map<string, Credential>;

  constructor(token: string, vault: Map<string, Credential>, mcpToken: string) {
    this.token = token;
    this.vault = vault;
    this.secrets = new Set([token, mcpToken]);
    for (const { username, password, totpSecret } of vault.values()) {
      this.secrets.add(username);
      this.secrets.add(password);
      if (totpSecret) this.secrets.add(totpSecret);
    }
  }

  run<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.pending.then(operation);
    this.pending = result.then(() => undefined, () => undefined);
    return result;
  }

  private async activePage(): Promise<Page> {
    if (!this.browser?.isConnected()) {
      const endpoint = new URL('ws://browserless:3000');
      endpoint.searchParams.set('token', this.token);
      const browser = await chromium.connectOverCDP(endpoint.toString(), { timeout: 15_000 });
      try {
        this.context = await browser.newContext({ acceptDownloads: false });
      } catch (error) {
        await browser.close();
        throw error;
      }
      this.browser = browser;
      this.page = undefined;
      this.canScreenshot = true;
    }
    if (!this.page || this.page.isClosed()) {
      this.page = await this.context!.newPage();
      this.page.setDefaultTimeout(10_000);
      this.page.setDefaultNavigationTimeout(20_000);
    }
    return this.page;
  }

  async navigate(url: string): Promise<void> {
    if (!['http:', 'https:'].includes(new URL(url).protocol)) throw new Error('Expected an HTTP(S) URL');
    await (await this.activePage()).goto(url, { waitUntil: 'domcontentloaded' });
  }

  async click(selector: string): Promise<void> {
    await (await this.activePage()).locator(selector).click();
  }

  async type(selector: string, text: string): Promise<void> {
    await (await this.activePage()).locator(selector).fill(text);
  }

  async snapshot(): Promise<string> {
    const page = await this.activePage();
    const body = await page.locator('body').innerText();
    return redact(`${page.url()}\n\n${body}`, this.secrets).slice(0, 16_000);
  }

  async screenshot(): Promise<Buffer | undefined> {
    const page = await this.activePage();
    if (!this.canScreenshot) return;
    return page.screenshot();
  }

  async fillLogin(site: string, selectors: LoginSelectors): Promise<'filled' | 'unknown' | 'domain' | 'totp' | 'fields'> {
    const login = this.vault.get(site);
    if (!login) return 'unknown';
    const page = await this.activePage();
    if (!allowedDomain(page.url(), login.domains)) return 'domain';
    const fields = [
      { selector: selectors.username, value: login.username },
      { selector: selectors.password, value: login.password },
    ];
    if (selectors.totp) {
      if (!login.totpSecret) return 'totp';
      const code = totp(login.totpSecret);
      this.secrets.add(code);
      fields.push({ selector: selectors.totp, value: code });
    }
    this.canScreenshot = false;
    const cdp = await page.context().newCDPSession(page);
    try {
      const { frameTree: { frame } } = await cdp.send('Page.getFrameTree');
      if (!allowedDomain(frame.url, login.domains)) return 'domain';
      const { executionContextId } = await cdp.send('Page.createIsolatedWorld', { frameId: frame.id, worldName: 'vault' });
      const { result } = await cdp.send('Runtime.callFunctionOn', {
        executionContextId,
        functionDeclaration: fillAllowedDocument.toString(),
        arguments: [{ value: { domains: login.domains, fields } }],
        returnByValue: true,
      });
      return result.value === true ? 'filled' : 'fields';
    } finally {
      await cdp.detach();
    }
  }
}
