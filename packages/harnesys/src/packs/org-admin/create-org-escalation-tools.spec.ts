import { describe, expect, test } from 'bun:test';
import type { EscalationPolicyPublic } from '@harnesys/contracts';
import type { CapabilityScope } from '../../domain/pack.ts';
import type { OrgAdminPort } from '../../ports/org-admin.ts';
import type { ToolDefinition } from '../../ports/tools.ts';
import { createOrgEscalationTools } from './create-org-escalation-tools.ts';
import { orgAdminCapability } from './index.ts';

const SCOPE: CapabilityScope = {
  orgId: 'org-1',
  agentId: 'agent-master',
  sourceIds: [],
  threadId: 'thread-1',
};

const CTX = { cwd: '/', paths: { allow: [] } };

const OLD_NAMES = [
  'org_escalation_events',
  'org_escalation_policy_create',
  'org_escalation_policy_delete',
  'org_escalation_policy_list',
  'org_escalation_policy_preview',
  'org_escalation_policy_update',
] as const;

function unexpected(name: string): () => never {
  return () => {
    throw new Error(`unexpected ${name}`);
  };
}

function fakeAdmin(overrides: Partial<OrgAdminPort>): OrgAdminPort {
  return {
    unitCreate: unexpected('unitCreate'),
    unitUpdate: unexpected('unitUpdate'),
    unitDelete: unexpected('unitDelete'),
    unitMemberAdd: unexpected('unitMemberAdd'),
    unitMemberUpdate: unexpected('unitMemberUpdate'),
    unitMemberRemove: unexpected('unitMemberRemove'),
    unitChain: unexpected('unitChain'),
    actorPrimaryUnitSet: unexpected('actorPrimaryUnitSet'),
    memberList: unexpected('memberList'),
    memberUpdate: unexpected('memberUpdate'),
    memberRemove: unexpected('memberRemove'),
    agentOwnerSet: unexpected('agentOwnerSet'),
    boardUnitSet: unexpected('boardUnitSet'),
    escalationPolicyList: unexpected('escalationPolicyList'),
    escalationPolicyCreate: unexpected('escalationPolicyCreate'),
    escalationPolicyUpdate: unexpected('escalationPolicyUpdate'),
    escalationPolicyDelete: unexpected('escalationPolicyDelete'),
    escalationPolicyPreview: unexpected('escalationPolicyPreview'),
    escalationEvents: unexpected('escalationEvents'),
    teamBootstrap: unexpected('teamBootstrap'),
    ...overrides,
  };
}

function escalationTool(admin: OrgAdminPort = fakeAdmin({})): ToolDefinition {
  const found = createOrgEscalationTools({
    admin,
    resolveScope: () => SCOPE,
  }).find((entry) => entry.name === 'org_escalation_policy');
  if (found === undefined) {
    throw new Error('org_escalation_policy missing');
  }
  return found;
}

describe('org_escalation_policy action tool', () => {
  test('replaces the six escalation tools with one flat action schema in code and meta', () => {
    const names = createOrgEscalationTools({
      admin: fakeAdmin({}),
      resolveScope: () => SCOPE,
    }).map((entry) => entry.name);
    expect(names).toEqual(['org_escalation_policy']);
    for (const old of OLD_NAMES) {
      expect(names).not.toContain(old);
      expect(orgAdminCapability.meta.tools.map((entry) => entry.name)).not.toContain(old);
    }
    expect(orgAdminCapability.meta.tools.map((entry) => entry.name)).toContain(
      'org_escalation_policy',
    );
    const schema = escalationTool().input as {
      properties: Record<string, { enum?: string[] }>;
      required?: string[];
    };
    expect(schema).not.toHaveProperty('oneOf');
    expect(schema.properties.departmentId).not.toHaveProperty('oneOf');
    expect(schema.properties.action?.enum).toEqual([
      'list',
      'create',
      'update',
      'delete',
      'preview',
      'events',
    ]);
    expect(schema.required).toEqual(['action']);
    for (const field of [
      'policyId',
      'name',
      'departmentId',
      'event',
      'statuses',
      'enabled',
      'steps',
      'confirm',
      'issueId',
      'subjectKind',
      'subjectId',
      'limit',
    ]) {
      expect(schema.properties).toHaveProperty(field);
    }
  });

  test('resolves side effects and operations per action', () => {
    const tool = escalationTool();
    expect(tool.sideEffect).toBe('destructive');
    for (const action of ['list', 'preview', 'events']) {
      expect(tool.sideEffectFor?.({ action })).toBe('read');
      expect(tool.operationsFor?.({ action })).toEqual(['read']);
    }
    for (const action of ['create', 'update']) {
      expect(tool.sideEffectFor?.({ action })).toBe('write');
      expect(tool.operationsFor?.({ action })).toEqual(['write']);
    }
    expect(tool.sideEffectFor?.({ action: 'delete' })).toBe('destructive');
    expect(tool.operationsFor?.({ action: 'delete' })).toEqual(['write']);
    expect(tool.operationsFor?.({ action: 'bogus' })).toEqual([]);
  });

  test('action list returns the port policies', async () => {
    const policies = [{ id: 'policy-1' }] as EscalationPolicyPublic[];
    const tool = escalationTool(
      fakeAdmin({
        escalationPolicyList: async () => policies,
      }),
    );
    expect(await tool.execute({ action: 'list' }, CTX)).toBe(policies);
  });

  test('actions create and update keep contract validation and enabled default', async () => {
    const calls: unknown[] = [];
    const tool = escalationTool(
      fakeAdmin({
        escalationPolicyCreate: async (_scope, body) => {
          calls.push(body);
          return {} as EscalationPolicyPublic;
        },
        escalationPolicyUpdate: async (_scope, policyId, body) => {
          calls.push({ policyId, body });
          return {} as EscalationPolicyPublic;
        },
      }),
    );
    expect(tool.input.properties?.statuses).toBeDefined();
    const rejected = await tool.execute(
      { action: 'create', name: 'Broken', event: 'not-an-event', steps: [] },
      CTX,
    );
    expect(rejected).toHaveProperty('error');
    const accepted = await tool.execute(
      {
        action: 'create',
        name: 'Aged',
        event: 'issue.status_aged',
        statuses: ['blocked'],
        steps: [{ afterMinutes: 0, target: { kind: 'subject-lead' }, action: { kind: 'notify' } }],
      },
      CTX,
    );
    expect(calls[0]).toEqual({
      name: 'Aged',
      event: 'issue.status_aged',
      statuses: ['blocked'],
      enabled: true,
      steps: [{ afterMinutes: 0, target: { kind: 'subject-lead' }, action: { kind: 'notify' } }],
    });
    const policyId = crypto.randomUUID();
    await tool.execute({ action: 'update', policyId, statuses: ['review'] }, CTX);
    expect(calls[1]).toEqual({ policyId, body: { statuses: ['review'] } });
    expect(accepted).not.toHaveProperty('error');
    const changedEvent = (await tool.execute(
      { action: 'update', policyId, event: 'issue.stalled' },
      CTX,
    )) as { error?: string };
    expect(changedEvent.error).toContain('event cannot be changed');
    expect(changedEvent.error).toContain('delete the policy and recreate');
    const changedScope = (await tool.execute(
      { action: 'update', policyId, departmentId: crypto.randomUUID() },
      CTX,
    )) as { error?: string };
    expect(changedScope.error).toContain('departmentId cannot be changed');
    expect(calls).toHaveLength(2);
  });

  test('action update rejects a missing policyId', async () => {
    const result = (await escalationTool().execute({ action: 'update', enabled: false }, CTX)) as {
      error?: string;
    };
    expect(result.error).toContain('policyId');
  });

  test('action delete requires policyId and confirm=true and returns ok', async () => {
    const deletes: unknown[] = [];
    const tool = escalationTool(
      fakeAdmin({
        escalationPolicyDelete: async (_scope, input) => {
          deletes.push(input);
        },
      }),
    );
    const policyId = crypto.randomUUID();
    const missingConfirm = await tool.execute({ action: 'delete', policyId }, CTX);
    expect(missingConfirm).toHaveProperty('error');
    expect(deletes).toHaveLength(0);
    const deleted = await tool.execute({ action: 'delete', policyId, confirm: true }, CTX);
    expect(deleted).toEqual({ ok: true, policyId });
    expect(deletes).toEqual([{ policyId, confirm: true }]);
  });

  test('action events applies the default limit', async () => {
    const queries: unknown[] = [];
    const tool = escalationTool(
      fakeAdmin({
        escalationEvents: async (_scope, query) => {
          queries.push(query);
          return [];
        },
      }),
    );
    await tool.execute({ action: 'events', subjectKind: 'issue', subjectId: 'issue-1' }, CTX);
    expect(queries).toEqual([{ subjectKind: 'issue', subjectId: 'issue-1', limit: 100 }]);
  });

  test('action preview passes an optional issueId through to the port', async () => {
    const calls: Array<{ scopes: CapabilityScope; policyId: string; issueId?: string }> = [];
    const tool = escalationTool(
      fakeAdmin({
        escalationPolicyPreview: async (scope, policyId, issueId) => {
          calls.push({ scopes: scope, policyId, ...(issueId === undefined ? {} : { issueId }) });
          return { policy: {} as never, subject: null, steps: [] };
        },
      }),
    );
    const policyId = '6f1e3a0e-1c1e-4d1e-9a4e-1e0f0a0b0c0d';
    const issueId = '7a2f4b1f-2d2f-4e2f-8b5f-2f1a1b1c1d1e';
    await tool.execute({ action: 'preview', policyId }, CTX);
    await tool.execute({ action: 'preview', policyId, issueId }, CTX);
    expect(calls).toEqual([
      { scopes: SCOPE, policyId },
      { scopes: SCOPE, policyId, issueId },
    ]);
  });

  test('unknown action returns an error naming the valid actions', async () => {
    const result = (await escalationTool().execute({ action: 'rename' }, CTX)) as {
      error?: string;
    };
    expect(result.error).toContain('unknown action: "rename"');
    expect(result.error).toContain('list, create, update, delete, preview, events');
  });
});
