import { describe, expect, test } from 'bun:test';
import { base32Decode, matchingTotpCounter, otpauthUrl, totpAtCounter } from './totp.ts';

const RFC_SECRET = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';

describe('totp', () => {
  test('matches RFC 6238 SHA1 vectors', () => {
    expect(Buffer.from(base32Decode(RFC_SECRET)).toString('utf8')).toBe('12345678901234567890');
    expect(totpAtCounter(RFC_SECRET, Math.floor(59 / 30))).toBe('287082');
    expect(totpAtCounter(RFC_SECRET, Math.floor(1111111109 / 30))).toBe('081804');
    expect(totpAtCounter(RFC_SECRET, Math.floor(1111111111 / 30))).toBe('050471');
    expect(totpAtCounter(RFC_SECRET, Math.floor(1234567890 / 30))).toBe('005924');
    expect(totpAtCounter(RFC_SECRET, Math.floor(2000000000 / 30))).toBe('279037');
    expect(totpAtCounter(RFC_SECRET, Math.floor(20000000000 / 30))).toBe('353130');
  });

  test('accepts the current step and one step on either side', () => {
    const atMs = 59_000;
    expect(matchingTotpCounter(RFC_SECRET, '287082', atMs)).toBe(1);
    expect(matchingTotpCounter(RFC_SECRET, '287082', atMs + 30_000)).toBe(1);
    expect(matchingTotpCounter(RFC_SECRET, '000000', atMs)).toBeNull();
    expect(matchingTotpCounter(RFC_SECRET, '28708', atMs)).toBeNull();
  });

  test('builds an otpauth url', () => {
    const url = otpauthUrl('SECRET', 'ada', 'Harnesys');
    expect(url.startsWith('otpauth://totp/Harnesys:ada?')).toBe(true);
    expect(url).toContain('secret=SECRET');
    expect(url).toContain('issuer=Harnesys');
    expect(url).toContain('algorithm=SHA1');
  });
});
