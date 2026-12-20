import { describe, expect, test } from 'bun:test';
import {
  orgIdFromPath,
  orgIdFromRequest,
  orgScopeFromRequest,
} from './worker-desk-proxy.ts';

describe('worker desk proxy helpers', () => {
  test('path org id is the source of truth for org-scoped routes', () => {
    const url = new URL('http://localhost/api/orgs/abc/agents');
    expect(orgIdFromRequest(url, 'hdr')).toBe('abc');
    expect(orgIdFromRequest(url, null)).toBe('abc');
    expect(orgIdFromRequest(url, 'abc')).toBe('abc');
  });

  test('header org id is used when the route has no org path', () => {
    const url = new URL('http://localhost/api/fleet/nodes');
    expect(orgIdFromRequest(url, 'hdr')).toBe('hdr');
    expect(orgIdFromRequest(url, '  hdr  ')).toBe('hdr');
    expect(orgIdFromRequest(url, '   ')).toBeNull();
    expect(orgIdFromRequest(url, null)).toBeNull();
  });

  test('reports a mismatch when header and path disagree', () => {
    const mismatch = orgScopeFromRequest(
      new URL('http://localhost/api/orgs/path-org/workflows'),
      'header-org',
    );
    expect(mismatch).toEqual({
      pathOrgId: 'path-org',
      headerOrgId: 'header-org',
      orgId: 'path-org',
      mismatch: true,
    });
    const matched = orgScopeFromRequest(
      new URL('http://localhost/api/orgs/same/workflows'),
      'same',
    );
    expect(matched.mismatch).toBe(false);
    expect(matched.orgId).toBe('same');
  });

  test('decodes percent-encoded path segments like the router does', () => {
    expect(orgIdFromPath(new URL('http://localhost/api/orgs/org%2D1/workflows'))).toBe('org-1');
    expect(orgIdFromPath(new URL('http://localhost/api/orgs/activate'))).toBeNull();
    expect(orgIdFromPath(new URL('http://localhost/api/orgs'))).toBeNull();
  });
});
