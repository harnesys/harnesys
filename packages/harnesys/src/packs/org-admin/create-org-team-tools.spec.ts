import { describe, expect, test } from 'bun:test';
import type { TeamBootstrapBody, TeamBootstrapResult } from '@harnesys/contracts';
import { validateToolInput } from '../../application/tool-registry.ts';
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
            sharedSourceIds: ['source-1'],
            sourceLevels: { 'source-1': 'edit' },
            budget: { maxSteps: 5 },
            permissions: { 'fs.write': 'ask' },
            color: 'green',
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
      agents: [
        {
          key: 'lead',
          unitRole: 'member',
          isPrimary: true,
          sharedSourceIds: ['source-1'],
          sourceLevels: { 'source-1': 'edit' },
          budget: { maxSteps: 5 },
          permissions: { 'fs.write': 'ask' },
          color: 'green',
        },
      ],
    });
    expect(bootstrap.description).toContain('20 units');
    expect(bootstrap.description).toContain('8-128 characters');
    expect(bootstrap.description).toContain('does not send approvals, invitations or credentials');
    expect(bootstrap.description).toContain('unit-scoped only');
  });

  test('keeps the schema compact while preserving required fields and top-level types', () => {
    const tools =
      orgAdminCapability.create({
        ports: { admin: fakeAdmin(async () => ({}) as TeamBootstrapResult) },
        spec: {},
        scope: SCOPE,
      }).tools ?? [];
    const bootstrap = tools.find((entry) => entry.name === 'org_team_bootstrap');
    if (bootstrap === undefined) {
      throw new Error('org_team_bootstrap missing');
    }
    const schemaText = JSON.stringify(bootstrap.input);
    expect(bootstrap.description.length + schemaText.length).toBeLessThan(6000);
    expect(schemaText.length).toBeLessThan(5000);
    expect(bootstrap.input.required).toEqual(['idempotencyKey', 'name', 'agents', 'board']);
    expect(bootstrap.input.additionalProperties).toBe(false);
    expect(validateToolInput(bootstrap.input, { idempotencyKey: 'short', name: 'A' }).ok).toBe(
      false,
    );
    expect(
      validateToolInput(bootstrap.input, {
        idempotencyKey: 'bootstrap-key',
        name: 'Alpha',
        agents: [
          {
            key: 'lead',
            name: 'Lead',
            role: 'lead',
            instructions: 'Lead the team',
            unit: { kind: 'new', key: 'team' },
            sharedSourceIds: ['source-1'],
            sourceLevels: { 'source-1': 'edit' },
            budget: { maxSteps: 5 },
            graph: { nodes: {}, edges: [] },
            permissions: { 'fs.write': 'ask' },
            color: 'green',
          },
        ],
        board: {
          name: 'Board',
          statuses: [
            { key: 'todo', label: 'Todo', category: 'backlog', order: 0, isEntry: true },
            { key: 'done', label: 'Done', category: 'finished', order: 1, isEntry: false },
          ],
          rules: [],
        },
      }).ok,
    ).toBe(true);
  });

  test('rejects invalid nested input with field, fix and reference before calling admin', async () => {
    let called = false;
    const tools =
      orgAdminCapability.create({
        ports: {
          admin: fakeAdmin(async () => {
            called = true;
            return {} as TeamBootstrapResult;
          }),
        },
        spec: {},
        scope: SCOPE,
      }).tools ?? [];
    const bootstrap = tools.find((entry) => entry.name === 'org_team_bootstrap');
    if (bootstrap === undefined) {
      throw new Error('org_team_bootstrap missing');
    }
    const missingIdentity = await bootstrap.execute(
      {
        idempotencyKey: 'bootstrap-key',
        name: 'Alpha',
        agents: [{ key: 'lead' }],
        board: {
          name: 'Board',
          statuses: [
            { key: 'todo', label: 'Todo', category: 'backlog', order: 0, isEntry: true },
            { key: 'done', label: 'Done', category: 'finished', order: 1, isEntry: false },
          ],
          rules: [],
        },
      },
      CTX,
    );
    const missingIdentityError = (missingIdentity as { error: string }).error;
    expect(missingIdentityError).toContain('agents.0.name');
    expect(missingIdentityError).toContain('presetId');
    expect(missingIdentityError).toContain('references/team-bootstrap.md');

    const badPolicyStep = await bootstrap.execute(
      {
        idempotencyKey: 'bootstrap-key',
        name: 'Alpha',
        agents: [
          {
            key: 'lead',
            name: 'Lead',
            role: 'lead',
            instructions: 'Lead the team',
          },
        ],
        board: {
          name: 'Board',
          statuses: [
            { key: 'todo', label: 'Todo', category: 'backlog', order: 0, isEntry: true },
            { key: 'done', label: 'Done', category: 'finished', order: 1, isEntry: false },
          ],
          rules: [],
        },
        escalationPolicies: [
          {
            key: 'bad',
            name: 'Bad',
            event: 'issue.unassigned',
            unit: { kind: 'new', key: 'missing' },
            steps: [
              {
                afterMinutes: 0,
                target: { kind: 'nope' },
                action: { kind: 'notify' },
              },
            ],
          },
        ],
      },
      CTX,
    );
    const badPolicyStepError = (badPolicyStep as { error: string }).error;
    expect(badPolicyStepError).toContain('escalationPolicies.0.steps.0.target');
    expect(badPolicyStepError).toContain('references/team-bootstrap.md');
    expect(called).toBe(false);
  });
});
