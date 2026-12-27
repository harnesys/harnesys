import { describe, expect, test } from 'bun:test';
import { isSecureRequest } from './session.controller.ts';

describe('refresh cookie Secure flag', () => {
  test('uses HTTPS directly or behind a TLS-terminating proxy', () => {
    expect(isSecureRequest('https:', null)).toBe(true);
    expect(isSecureRequest('http:', 'https')).toBe(true);
    expect(isSecureRequest('http:', 'https, http')).toBe(true);
  });

  test('stays false for plain HTTP requests', () => {
    expect(isSecureRequest('http:', null)).toBe(false);
    expect(isSecureRequest('http:', 'http')).toBe(false);
  });
});
