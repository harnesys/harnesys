import { describe, expect, test } from 'bun:test';
import type { TeamBootstrapBody, TeamBootstrapResult } from '@harnesys/contracts';
import type { CapabilityScope } from '../../domain/pack.ts';
import type { OrgAdminPort } from '../../ports/org-admin.ts';
import { orgAdminCapability } from './index.ts';

const CTX = { cwd: '/', paths: { allow: [] } };

const SCOPE: CapabilityScope = {
  orgId: 'org-1',
  agentId: 'agent-master',
  sourceIds: [],
  threadId: 'thread-1',
};

function unexpected(): never {
  throw new Error('unexpected org-admin call');
}

function fakeAdmin(
  teamBootstrap: (scope: CapabilityScope, body: TeamBootstrapBody) => Promise<TeamBootstrapResult>,
): OrgAdminPort {
  return {
    unitCreate: unexpected,
    unitUpdate: unexpected,
    unitDelete: unexpected,
    unitMemberAdd: unexpected,
    unitMemberUpdate: unexpected,
    unitMemberRemove: unexpected,
    unitChain: unexpected,
    actorPrimaryUnitSet: unexpected,
    memberList: unexpected,
    memberUpdate: unexpected,
    memberRemove: unexpected,
    agentOwnerSet: unexpected,
    boardUnitSet: unexpected,
    escalationPolicyList: unexpected,
    escalationPolicyCreate: unexpected,
    escalationPolicyUpdate: unexpected,
    escalationPolicyDelete: unexpected,
    escalationPolicyPreview: unexpected,
    escalationEvents: unexpected,
    teamBootstrap,
  };
}

describe('org_team_bootstrap tool', () => {
  test('parses defaults and returns warnings with the mode', async () => {
    const calls: unknown[] = [];
    const result = {
      idempotencyKey: 'bootstrap-key',
      teamName: 'Alpha',
      mode: 'applied',
      units: [],
      agents: [],
      board: { id: '6f1e3a0e-1c1e-4d1e-9a4e-1e0f0a0b0c0d', name: 'Board' },
      policies: [],
      warnings: ['unit "team" has no lead'],
      createdAt: '2026-01-01T00:00:00.000Z',
    } as TeamBootstrapResult;
    const admin = fakeAdmin(async (_scope, body) => {
      calls.push(body);
      return result;
    });
    const tools =
      orgAdminCapability.create({ ports: { admin }, spec: {}, scope: SCOPE }).tools ?? [];
    const bootstrap = tools.find((entry) => entry.name === 'org_team_bootstrap');
    if (bootstrap === undefined) {
      throw new Error('org_team_bootstrap missing');
    }
    const response = await bootstrap.execute(
      {
        idempotencyKey: 'bootstrap-key',
        name: 'Alpha',
        agents: [
          {
            key: 'lead',
            name: 'Lead',
            role: 'lead',
            instructions: 'Lead the team',
            modelId: 'model-1',
            unit: { kind: 'new', key: 'team' },
          },
        ],
        board: {
          name: 'Board',
          unit: { kind: 'new', key: 'team' },
          statuses: [
            { key: 'todo', label: 'Todo', category: 'backlog', order: 0, isEntry: true },
            { key: 'done', label: 'Done', category: 'finished', order: 1, isEntry: false },
          ],
          rules: [],
        },
      },
      CTX,
    );
    expect(response).toBe(result);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({
      idempotencyKey: 'bootstrap-key',
      units: [],
      escalationPolicies: [],
      agents: [{ key: 'lead', unitRole: 'member', isPrimary: true }],
    });
    expect(bootstrap.description).toContain('20 units');
    expect(bootstrap.description).toContain('8-128 characters');
    expect(bootstrap.description).toContain('does not send approvals, invitations or credentials');
    expect(bootstrap.description).toContain('unit-scoped only');
  });
});
