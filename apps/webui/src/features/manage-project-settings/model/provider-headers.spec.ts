import { describe, expect, test } from 'bun:test';
import {
  formatProviderHeaders,
  parseProviderHeaders,
  providerHeadersEqual,
} from './provider-headers';

describe('provider headers editor text', () => {
  test('parses Key: value lines and ignores blank lines', () => {
    expect(
      parseProviderHeaders('X-Tenant: acme\n\nAuthorization: Bearer token:with:colon'),
    ).toEqual({
      ok: true,
      headers: {
        'X-Tenant': 'acme',
        Authorization: 'Bearer token:with:colon',
      },
    });
  });

  test('reports the line number for malformed input', () => {
    const result = parseProviderHeaders('X-Ok: 1\nnot-a-header');
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toContain('Line 2');
    }
  });

  test('round-trips and compares headers independent of entry order', () => {
    const headers = { 'X-B': '2', 'X-A': '1' };
    const text = formatProviderHeaders(headers);
    expect(text).toBe('X-B: 2\nX-A: 1');
    expect(parseProviderHeaders(text)).toEqual({ ok: true, headers });
    expect(providerHeadersEqual({ 'X-A': '1', 'X-B': '2' }, headers)).toBe(true);
    expect(providerHeadersEqual(headers, { 'X-A': '1' })).toBe(false);
  });
});
