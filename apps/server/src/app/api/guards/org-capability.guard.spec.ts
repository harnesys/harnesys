import { describe, expect, test } from 'bun:test';
import { ForbiddenException, UnauthorizedException } from '@harnesys/brix';
import { OrgAccessOrTicketGuard } from './org-access-or-ticket.guard.ts';
import {
  AgentManageGuard,
  FleetInviteGuard,
  FleetManageGuard,
  FleetReadGuard,
  HostPromoteGuard,
  SecretReadGuard,
  SecretWriteGuard,
  SourceReadGuard,
  SourceWriteGuard,
  TerminalOpenGuard,
  TerminalReadGuard,
} from './org-capability.guard.ts';
import {
  context,
  expectForbidden,
  membership,
  membershipsFor,
  ORG_A,
} from './org-isolation.fixtures.ts';

describe('org capability guards', () => {
  test('enforce membership capabilities with role presets', () => {
    const orgPath = `/api/orgs/${ORG_A}/workflows`;
    const as = (role: 'owner' | 'admin' | 'operator' | 'viewer', path = orgPath) =>
      context(path, { orgId: ORG_A, role });

    expect(new FleetReadGuard().canActivate(as('operator'))).toBe(true);
    expectForbidden(() => new FleetReadGuard().canActivate(as('viewer')));
    expectForbidden(() => new FleetManageGuard().canActivate(as('operator')));
    expect(new FleetManageGuard().canActivate(as('admin'))).toBe(true);
    expect(new FleetInviteGuard().canActivate(as('admin'))).toBe(true);
    expectForbidden(() => new FleetInviteGuard().canActivate(as('viewer')));

    expectForbidden(() => new HostPromoteGuard().canActivate(as('admin')));
    expectForbidden(() => new HostPromoteGuard().canActivate(as('owner')));
    expect(
      new HostPromoteGuard().canActivate(
        context(orgPath, { orgId: ORG_A, role: 'owner', isHostAdmin: true }),
      ),
    ).toBe(true);

    expect(new AgentManageGuard().canActivate(as('operator'))).toBe(true);
    expectForbidden(() => new AgentManageGuard().canActivate(as('viewer')));

    expect(new SourceReadGuard().canActivate(as('viewer'))).toBe(true);
    expect(new SourceWriteGuard().canActivate(as('operator'))).toBe(true);
    expectForbidden(() => new SourceWriteGuard().canActivate(as('viewer')));

    expect(new TerminalReadGuard().canActivate(as('viewer'))).toBe(true);
    expectForbidden(() => new TerminalOpenGuard().canActivate(as('viewer')));
    expect(new TerminalOpenGuard().canActivate(as('operator'))).toBe(true);

    expectForbidden(() => new SecretReadGuard().canActivate(as('operator')));
    expectForbidden(() => new SecretWriteGuard().canActivate(as('operator')));
    expect(new SecretReadGuard().canActivate(as('admin'))).toBe(true);
    expect(new SecretWriteGuard().canActivate(as('owner'))).toBe(true);
  });

  test('reject missing principal, missing org, and mismatched org headers', () => {
    expect(() => new FleetReadGuard().canActivate(context('/api/fleet/nodes'))).toThrow(
      UnauthorizedException,
    );
    expect(() => new FleetReadGuard().canActivate(context('/api/fleet/nodes'))).toThrow(
      UnauthorizedException,
    );
    expectForbidden(() =>
      new FleetReadGuard().canActivate(
        context('/api/fleet/nodes', { orgId: ORG_A, role: 'owner' }),
      ),
    );
    expect(() =>
      new FleetReadGuard().canActivate(
        context('/api/fleet/nodes', { orgId: ORG_A, role: 'owner', headers: {} }),
      ),
    ).toThrow(ForbiddenException);
    expect(() => new OrgAccessOrTicketGuard(membershipsFor([]))).not.toThrow();
  });
});

describe('OrgAccessOrTicketGuard', () => {
  test('requires membership for session requests but lets local-ops tickets through', async () => {
    const memberGuard = new OrgAccessOrTicketGuard(membershipsFor([membership(ORG_A, 'viewer')]));
    expect(
      await memberGuard.canActivate(context(`/api/orgs/${ORG_A}/sources`, { orgId: ORG_A })),
    ).toBe(true);

    const strangerGuard = new OrgAccessOrTicketGuard(membershipsFor([]));
    await expect(
      strangerGuard.canActivate(context(`/api/orgs/${ORG_A}/sources`, { orgId: ORG_A })),
    ).rejects.toBeInstanceOf(ForbiddenException);

    const ticketGuard = new OrgAccessOrTicketGuard(membershipsFor([]));
    expect(
      await ticketGuard.canActivate(
        context(`/api/orgs/${ORG_A}/sources`, {
          method: 'POST',
          headers: { 'X-Harnesys-Ticket': 'ticket-value' },
        }),
      ),
    ).toBe(true);
    await expect(
      ticketGuard.canActivate(
        context(`/api/orgs/${ORG_A}/sources`, {
          method: 'GET',
          headers: { 'X-Harnesys-Ticket': 'ticket-value' },
        }),
      ),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    await expect(
      ticketGuard.canActivate(
        context(`/api/orgs/${ORG_A}/sources`, {
          method: 'POST',
          headers: { 'X-Org-Id': 'other', 'X-Harnesys-Ticket': 'ticket-value' },
        }),
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });
});
