import { createHmac } from 'node:crypto';
import { z } from 'zod';

const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const credential = z.strictObject({
  username: z.string().min(1),
  password: z.string().min(1),
  domains: z.array(z.string().regex(/^[a-z0-9-]+(?:\.[a-z0-9-]+)*$/i)).min(1),
  totpSecret: z.string().optional(),
});

export type Credential = z.infer<typeof credential>;

export function parseVault(value?: string): Map<string, Credential> {
  try {
    const entries = z.record(z.string().regex(/^[\w-]+$/), credential).parse(JSON.parse(value || '{}'));
    const vault = new Map(Object.entries(entries));
    for (const login of vault.values()) {
      login.domains = login.domains.map((domain) => domain.toLowerCase());
      if (login.totpSecret !== undefined) decodeBase32(login.totpSecret);
    }
    return vault;
  } catch {
    throw new Error('Invalid LOGIN_VAULT configuration');
  }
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
