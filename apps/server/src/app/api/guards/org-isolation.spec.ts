import { describe, expect, test } from 'bun:test';
import { ForbiddenException, UnauthorizedException } from '@harnesys/brix';
import { OrgIdRequiredException } from '../../domain/fleet/fleet.error.ts';
import { resolveOrgIdFromRequest } from '../org-id.ts';
import { DeskReadGuard, DeskWriteGuard } from './desk-access.guard.ts';
import { OrgAccessGuard } from './org-access.guard.ts';
import {
  context,
  expectForbidden,
  expectForbiddenAsync,
  membership,
  membershipsFor,
  ORG_A,
  ORG_B,
  USER_ID,
} from './org-isolation.fixtures.ts';
import { OrgUpdateGuard } from './org-update.guard.ts';
import { ORG_SCOPE_MISMATCH_MESSAGE, orgScopeFromRequest } from './worker-desk-proxy.ts';

describe('org isolation guards (path orgId is source of truth)', () => {
  test('OrgAccessGuard accepts matching header/path, path-only and non-org header routes', async () => {
    const calls: string[] = [];
    const guard = new OrgAccessGuard(
      membershipsFor([membership(ORG_A, 'viewer'), membership(ORG_B, 'viewer')], calls),
    );

    const matched = await guard.canActivate(
      context(`/api/orgs/${ORG_B}/workflows`, {
        headers: { 'x-org-id': ORG_B },
        orgId: ORG_B,
        role: 'viewer',
      }),
    );
    expect(matched).toBe(true);

    const pathOnly = await guard.canActivate(
      context(`/api/orgs/${ORG_A}/workflows`, { orgId: ORG_A, role: 'viewer' }),
    );
    expect(pathOnly).toBe(true);

    const headerOnly = await guard.canActivate(
      context('/api/fleet/nodes', { headers: { 'X-Org-Id': ORG_A }, orgId: ORG_A }),
    );
    expect(headerOnly).toBe(true);

    // Membership is always checked against the path org, never the header.
    expect(calls).toEqual([`${USER_ID}:${ORG_B}`, `${USER_ID}:${ORG_A}`, `${USER_ID}:${ORG_A}`]);
  });

  test('OrgAccessGuard rejects mismatched header/path even when the user belongs to both orgs', async () => {
    const guard = new OrgAccessGuard(
      membershipsFor([membership(ORG_A, 'owner'), membership(ORG_B, 'owner')]),
    );
    await expectForbiddenAsync(
      () =>
        guard.canActivate(
          context(`/api/orgs/${ORG_B}/workflows`, {
            headers: { 'x-org-id': ORG_A },
            orgId: ORG_A,
          }),
        ),
      ORG_SCOPE_MISMATCH_MESSAGE,
    );
  });

  test('OrgAccessGuard rejects users without membership in the path org', async () => {
    const guard = new OrgAccessGuard(membershipsFor([membership(ORG_A, 'owner')]));
    await expectForbiddenAsync(() =>
      guard.canActivate(
        context(`/api/orgs/${ORG_B}/workflows`, {
          headers: { 'x-org-id': ORG_B },
          orgId: ORG_A,
        }),
      ),
    );
  });

  test('OrgAccessGuard requires an org and a user principal', async () => {
    const guard = new OrgAccessGuard(membershipsFor([membership(ORG_A, 'owner')]));
    await expect(
      guard.canActivate(context('/api/fleet/nodes', { orgId: ORG_A })),
    ).rejects.toBeInstanceOf(OrgIdRequiredException);
    await expect(guard.canActivate(context(`/api/orgs/${ORG_A}/workflows`))).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  test('desk read/write guards use path org and reject mismatched headers', () => {
    const mismatchHeaders = { 'x-org-id': ORG_A };
    expect(() =>
      new DeskReadGuard().canActivate(
        context(`/api/orgs/${ORG_B}/workflows`, {
          headers: mismatchHeaders,
          orgId: ORG_B,
          role: 'owner',
        }),
      ),
    ).toThrow(ForbiddenException);
    expect(() =>
      new DeskWriteGuard().canActivate(
        context(`/api/orgs/${ORG_B}/workflows`, {
          headers: mismatchHeaders,
          orgId: ORG_B,
          role: 'owner',
        }),
      ),
    ).toThrow(ForbiddenException);

    expect(
      new DeskReadGuard().canActivate(
        context(`/api/orgs/${ORG_B}/workflows`, {
          headers: { 'x-org-id': ORG_B },
          orgId: ORG_B,
          role: 'viewer',
        }),
      ),
    ).toBe(true);
    expect(
      new DeskWriteGuard().canActivate(
        context(`/api/orgs/${ORG_B}/workflows`, {
          headers: { 'x-org-id': ORG_B },
          orgId: ORG_B,
          role: 'operator',
        }),
      ),
    ).toBe(true);
    expect(() =>
      new DeskWriteGuard().canActivate(
        context(`/api/orgs/${ORG_B}/workflows`, { orgId: ORG_B, role: 'viewer' }),
      ),
    ).toThrow(ForbiddenException);

    // Requests without X-Org-Id on org-scoped routes keep working from the path.
    expect(
      new DeskReadGuard().canActivate(
        context(`/api/orgs/${ORG_A}/workflows`, { orgId: ORG_A, role: 'viewer' }),
      ),
    ).toBe(true);

    // Header-only routes still use the header.
    expect(
      new DeskReadGuard().canActivate(
        context('/api/threads/t-1/attachments', {
          headers: { 'x-org-id': ORG_A },
          orgId: ORG_A,
          role: 'viewer',
        }),
      ),
    ).toBe(true);

    // A principal from a different org cannot satisfy path-org access.
    expectForbidden(() =>
      new DeskWriteGuard().canActivate(
        context(`/api/orgs/${ORG_B}/workflows`, { orgId: ORG_A, role: 'owner' }),
      ),
    );
    expectForbidden(() =>
      new DeskReadGuard().canActivate(context(`/api/orgs/${ORG_B}/workflows`, { orgId: ORG_A })),
    );
    expectForbidden(() =>
      new DeskReadGuard().canActivate(context('/api/fleet/nodes', { orgId: ORG_A })),
    );
  });

  test('duplicate or differently-cased headers cannot smuggle another org', () => {
    const headers = new Headers();
    headers.append('X-Org-Id', ORG_A);
    headers.append('x-org-id', ORG_B);
    expect(headers.get('X-Org-Id')).toBe(`${ORG_A}, ${ORG_B}`);
    const scope = orgScopeFromRequest(
      new URL(`http://localhost/api/orgs/${ORG_B}/workflows`),
      headers.get('X-Org-Id'),
    );
    expect(scope.orgId).toBe(ORG_B);
    expect(scope.mismatch).toBe(true);

    // Header-only route: the combined value resolves to no membership instead of one org.
    expectForbidden(() =>
      new DeskReadGuard().canActivate(
        context('/api/fleet/nodes', { headers, orgId: ORG_A, role: 'owner' }),
      ),
    );
    // Org-path route with a differently-cased matching header works.
    expect(
      new DeskReadGuard().canActivate(
        context(`/api/orgs/${ORG_B}/workflows`, {
          headers: { 'x-org-id': `  ${ORG_B}  ` },
          orgId: ORG_B,
          role: 'viewer',
        }),
      ),
    ).toBe(true);
  });

  test('OrgUpdateGuard enforces path org, mismatch rejection and org.update role', () => {
    expect(
      new OrgUpdateGuard().canActivate(
        context(`/api/orgs/${ORG_A}/backup`, {
          headers: { 'x-org-id': ORG_A },
          orgId: ORG_A,
          role: 'owner',
        }),
      ),
    ).toBe(true);
    expect(
      new OrgUpdateGuard().canActivate(
        context(`/api/orgs/${ORG_A}/backup`, { orgId: ORG_A, role: 'admin' }),
      ),
    ).toBe(true);
    expectForbidden(() =>
      new OrgUpdateGuard().canActivate(
        context(`/api/orgs/${ORG_B}/backup`, {
          headers: { 'x-org-id': ORG_A },
          orgId: ORG_A,
          role: 'owner',
        }),
      ),
    );
    expectForbidden(() =>
      new OrgUpdateGuard().canActivate(
        context(`/api/orgs/${ORG_A}/backup`, { orgId: ORG_A, role: 'viewer' }),
      ),
    );
    expectForbidden(() =>
      new OrgUpdateGuard().canActivate(
        context(`/api/orgs/${ORG_B}/backup`, { orgId: ORG_A, role: 'owner' }),
      ),
    );
  });

  test('org id decorators use path org, verify header and keep query fallback off org routes', () => {
    const matched = new Request(`http://localhost/api/orgs/${ORG_B}/workflows`, {
      headers: { 'x-org-id': ORG_B },
    });
    expect(resolveOrgIdFromRequest(matched, { allowQuery: false })).toBe(ORG_B);

    const pathOnly = new Request(`http://localhost/api/orgs/${ORG_B}/workflows`);
    expect(resolveOrgIdFromRequest(pathOnly, { allowQuery: false })).toBe(ORG_B);

    const mismatch = new Request(`http://localhost/api/orgs/${ORG_B}/workflows`, {
      headers: { 'x-org-id': ORG_A },
    });
    expectForbidden(
      () => resolveOrgIdFromRequest(mismatch, { allowQuery: false }),
      ORG_SCOPE_MISMATCH_MESSAGE,
    );
    expectForbidden(
      () => resolveOrgIdFromRequest(mismatch, { allowQuery: true }),
      ORG_SCOPE_MISMATCH_MESSAGE,
    );

    // Non-org path routes keep header/query conventions.
    const headerOnly = new Request('http://localhost/api/threads/t-1/attachments', {
      headers: { 'X-Org-Id': ORG_A },
    });
    expect(resolveOrgIdFromRequest(headerOnly, { allowQuery: false })).toBe(ORG_A);
    const queryOnly = new Request(`http://localhost/api/threads/t-1/attachments?orgId=${ORG_A}`);
    expect(resolveOrgIdFromRequest(queryOnly, { allowQuery: true })).toBe(ORG_A);
    expect(() => resolveOrgIdFromRequest(queryOnly, { allowQuery: false })).toThrow(
      OrgIdRequiredException,
    );

    // Query orgId cannot override an org-scoped path (even without a header).
    const pathWithQuery = new Request(
      `http://localhost/api/orgs/${ORG_B}/workflows?orgId=${ORG_A}`,
    );
    expect(resolveOrgIdFromRequest(pathWithQuery, { allowQuery: true })).toBe(ORG_B);
  });
});
