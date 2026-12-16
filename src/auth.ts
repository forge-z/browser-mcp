import { createHash, timingSafeEqual } from 'node:crypto';

export function requireToken(value: string | undefined, name: string): string {
  if (!value || /\s/.test(value)) throw new Error(`Set ${name} to a nonempty token without whitespace`);
  return value;
}

export function bearerAuth(token: string): (header: string | undefined) => boolean {
  const hash = (value: string) => createHash('sha256').update(value).digest();
  const expected = hash(token);
  return (header) => {
    const match = /^Bearer ([^\s]+)$/i.exec(header ?? '');
    return match !== null && timingSafeEqual(hash(match[1]), expected);
  };
}
