import { describe, expect, test } from 'bun:test';
import {
  hostnameFromUrl,
  matchNetHostPattern,
  netHostDecision,
  netHostPatternIssue,
  normalizeNetHost,
} from './net-host.ts';

describe('net host patterns', () => {
  test('normalizes hostnames and extracts them from http(s) URLs', () => {
    expect(normalizeNetHost('GitHub.COM.')).toBe('github.com');
    expect(hostnameFromUrl('https://api.github.com/repos')).toBe('api.github.com');
    expect(hostnameFromUrl('ftp://example.com')).toBeUndefined();
  });

  test('rejects URL paths and accepts host, wildcard, IP, and *', () => {
    expect(netHostPatternIssue('https://github.com')).toBeDefined();
    expect(netHostPatternIssue('github.com/org')).toBeDefined();
    expect(netHostPatternIssue('*')).toBeUndefined();
    expect(netHostPatternIssue('*.github.com')).toBeUndefined();
    expect(netHostPatternIssue('github.com')).toBeUndefined();
    expect(netHostPatternIssue('10.0.0.1')).toBeUndefined();
  });

  test('wildcards match the domain and its subdomains', () => {
    expect(matchNetHostPattern('github.com', '*.github.com')).toBe(true);
    expect(matchNetHostPattern('api.github.com', '*.github.com')).toBe(true);
    expect(matchNetHostPattern('evil.com', '*.github.com')).toBe(false);
    expect(matchNetHostPattern('api.github.com', '*')).toBe(true);
  });

  test('deny wins, allowlist mode asks unknowns, otherwise pass', () => {
    const rules = [
      { pattern: '*.github.com', effect: 'allow' as const },
      { pattern: 'evil.com', effect: 'deny' as const },
    ];
    expect(netHostDecision({ host: 'api.github.com', rules, allowlistForced: false })).toBe(
      'allow',
    );
    expect(netHostDecision({ host: 'evil.com', rules, allowlistForced: false })).toBe('deny');
    expect(netHostDecision({ host: 'example.com', rules, allowlistForced: false })).toBe('ask');
    expect(netHostDecision({ host: 'example.com', rules: [], allowlistForced: true })).toBe('ask');
    expect(netHostDecision({ host: 'example.com', rules: [], allowlistForced: false })).toBe(
      'pass',
    );
  });
});
