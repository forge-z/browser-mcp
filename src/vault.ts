import { createHmac } from 'node:crypto';
import { z } from 'zod';

const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const siteEntries = z.record(z.string().regex(/^[\w-]+$/), z.unknown());
const credential = z.strictObject({
  username: z.string().min(1),
  password: z.string().min(1),
  domains: z.array(z.string().regex(/^[a-z0-9-]+(?:\.[a-z0-9-]+)*$/i)).min(1),
  totpSecret: z.string().optional(),
});

export type Credential = z.infer<typeof credential>;

function tryJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

function parseInput(text: string): unknown {
  let parsed = tryJson(text);
  const quote = text[0];
  if (typeof parsed === 'string' || (parsed === undefined && text.length >= 2
    && (quote === "'" || quote === '"') && text.endsWith(quote))) {
    text = (typeof parsed === 'string' ? parsed : text.slice(1, -1)).trim();
    parsed = tryJson(text);
  }
  if (parsed !== undefined) return parsed;

  if (/^[A-Za-z0-9+/]+={0,2}$/.test(text)) {
    const bytes = Buffer.from(text, 'base64');
    const canonical = bytes.toString('base64');
    if (text === canonical || text === canonical.replace(/=+$/, '')) {
      try {
        const decoded = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
        return JSON.parse(decoded);
      } catch {
        throw new Error('LOGIN_VAULT base64 value must decode to valid UTF-8 JSON');
      }
    }
  }
  throw new Error('LOGIN_VAULT is not valid JSON or base64-encoded JSON');
}

function credentialIssue(path: string, issue: z.ZodIssue): string {
  if (issue.code === 'unrecognized_keys') return `${path}: contains an unrecognized field`;
  const [field, index] = issue.path;
  switch (field) {
    case 'username':
    case 'password':
      return `${path}.${field}: expected a nonempty string`;
    case 'domains':
      return typeof index === 'number'
        ? `${path}.domains[${index}]: expected a hostname only, not a URL`
        : `${path}.domains: expected a nonempty list of hostnames`;
    case 'totpSecret':
      return `${path}.totpSecret: expected a Base32 string`;
    default:
      return `${path}: expected a credential object`;
  }
}

export function parseVault(value?: string): Map<string, Credential> {
  const text = value?.trim();
  const vault = new Map<string, Credential>();
  if (!text) return vault;

  const entries = siteEntries.safeParse(parseInput(text));
  if (!entries.success) {
    throw new Error(entries.error.issues[0].code === 'invalid_key'
      ? 'LOGIN_VAULT contains an invalid site name; use letters, digits, underscores or hyphens'
      : 'LOGIN_VAULT must be a JSON object keyed by site name');
  }

  for (const [index, [site, entry]] of Object.entries(entries.data).entries()) {
    const path = `LOGIN_VAULT entry #${index + 1}`;
    const result = credential.safeParse(entry);
    if (!result.success) throw new Error(credentialIssue(path, result.error.issues[0]));
    const login = result.data;
    login.domains = login.domains.map((domain) => domain.toLowerCase());
    if (login.totpSecret !== undefined) {
      try {
        decodeBase32(login.totpSecret);
      } catch {
        throw new Error(`${path}.totpSecret: invalid Base32 secret`);
      }
    }
    vault.set(site, login);
  }
  return vault;
}

export function decodeBase32(secret: string): Buffer {
  const match = /^([A-Z2-7]+)(=*)$/i.exec(secret);
  if (!match) throw new Error('Invalid Base32 secret');
  const letters = match[1].toUpperCase();
  const padding = match[2].length;
  if ((padding && (padding + letters.length) % 8 !== 0) || ![0, 2, 4, 5, 7].includes(letters.length % 8)) {
    throw new Error('Invalid Base32 secret');
  }
  const bytes: number[] = [];
  let value = 0;
  let bits = 0;
  for (const letter of letters) {
    value = (value << 5) | alphabet.indexOf(letter);
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      bytes.push(value >> bits);
      value &= (1 << bits) - 1;
    }
  }
  if (value) throw new Error('Invalid Base32 secret');
  return Buffer.from(bytes);
}

export function totp(secret: string, now = Date.now()): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(now / 30_000)));
  const digest = createHmac('sha1', decodeBase32(secret)).update(counter).digest();
  const offset = digest[digest.length - 1] & 0x0f;
  return String((digest.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}

export function redact(text: string, values: Iterable<string>): string {
  const secrets = [...new Set(values)].filter(Boolean).sort((a, b) => b.length - a.length);
  if (!secrets.length) return text;
  const pattern = secrets.map((secret) => secret.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
  return text.replace(new RegExp(pattern, 'g'), '[redacted]');
}
