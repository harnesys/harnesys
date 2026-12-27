import { describe, expect, test } from 'bun:test';
import { orgIdHeaderForPath } from './client';

describe('orgIdHeaderForPath', () => {
  test('uses the path organization on org-scoped routes even when another org is active', () => {
    expect(orgIdHeaderForPath('/api/orgs/org-b/providers', 'org-a')).toBe('org-b');
    expect(orgIdHeaderForPath('/api/orgs/org%2Fb/settings', 'org-a')).toBe('org/b');
    expect(orgIdHeaderForPath('http://localhost:47474/api/orgs/org-b/agents?x=1', 'org-a')).toBe(
      'org-b',
    );
  });

  test('omits the header on machine-level organization routes', () => {
    expect(orgIdHeaderForPath('/api/orgs', 'org-a')).toBeNull();
    expect(orgIdHeaderForPath('/api/orgs/org-b', 'org-a')).toBeNull();
    expect(orgIdHeaderForPath('/api/orgs/org-b/activate', 'org-a')).toBeNull();
  });

  test('falls back to the active organization on routes without an org path segment', () => {
    expect(orgIdHeaderForPath('/api/threads?limit=5', 'org-a')).toBe('org-a');
    expect(orgIdHeaderForPath('/api/orgs/activate/foo', 'org-a')).toBe('org-a');
    expect(orgIdHeaderForPath('/api/threads', null)).toBeNull();
  });
});
