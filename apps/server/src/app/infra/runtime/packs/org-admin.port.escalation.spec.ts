import { describe, expect, test } from 'bun:test';
import type {
  CreateEscalationPolicyBody,
  EscalationEventPublic,
  EscalationPolicyPreviewResponse,
  EscalationPolicyPublic,
  ListEscalationEventsQuery,
  UpdateEscalationPolicyBody,
} from '@harnesys/contracts';
import { harness, ORG, SCOPE, useCases } from './org-admin.port.fixture.ts';

describe('OrgAdminPackPort escalation', () => {
  test('delegates list/create/update/preview/events with typed bodies', async () => {
    const calls: unknown[] = [];
    const policy = { id: 'policy-1' } as EscalationPolicyPublic;
    const preview = { policy, subject: null, steps: [] } as EscalationPolicyPreviewResponse;
    const body = {
      name: 'Unassigned',
      event: 'issue.unassigned',
      enabled: true,
      steps: [],
    } as CreateEscalationPolicyBody;
    const update = { enabled: false } as UpdateEscalationPolicyBody;
    const query: ListEscalationEventsQuery = {
      subjectKind: 'issue',
      subjectId: 'issue-1',
      limit: 10,
    };
    const port = harness({
      useCases: useCases({
        escalations: {
          list: {
            execute: async (input: unknown) => {
              calls.push(input);
              return { items: [policy] };
            },
          },
          create: {
            execute: async (input: unknown) => {
              calls.push(input);
              return policy;
            },
          },
          update: {
            execute: async (input: unknown) => {
              calls.push(input);
              return policy;
            },
          },
          preview: {
            execute: async (input: unknown) => {
              calls.push(input);
              return preview;
            },
          },
          events: {
            execute: async (input: unknown) => {
              calls.push(input);
              return { items: [{ id: 'event-1' } as EscalationEventPublic] };
            },
          },
        },
      }),
    }).port;
    expect(await port.escalationPolicyList(SCOPE)).toEqual([policy]);
    expect(await port.escalationPolicyCreate(SCOPE, body)).toBe(policy);
    expect(await port.escalationPolicyUpdate(SCOPE, 'policy-1', update)).toBe(policy);
    expect(await port.escalationPolicyPreview(SCOPE, 'policy-1')).toBe(preview);
    expect(await port.escalationPolicyPreview(SCOPE, 'policy-1', 'issue-1')).toBe(preview);
    expect(await port.escalationEvents(SCOPE, query)).toEqual([
      { id: 'event-1' } as EscalationEventPublic,
    ]);
    expect(calls).toEqual([
      { orgId: ORG },
      { orgId: ORG, body },
      { orgId: ORG, policyId: 'policy-1', body: update },
      { orgId: ORG, policyId: 'policy-1' },
      { orgId: ORG, policyId: 'policy-1', issueId: 'issue-1' },
      { orgId: ORG, query },
    ]);
  });

  test('escalation delete enforces confirmation', async () => {
    const calls: unknown[] = [];
    const port = harness({
      useCases: useCases({
        escalations: {
          delete: {
            execute: async (input: unknown) => {
              calls.push(input);
            },
          },
        },
      }),
    }).port;
    await expect(
      port.escalationPolicyDelete(SCOPE, { policyId: 'policy-1', confirm: false }),
    ).rejects.toThrow('pass confirm=true');
    await port.escalationPolicyDelete(SCOPE, { policyId: 'policy-1', confirm: true });
    expect(calls).toEqual([{ orgId: ORG, policyId: 'policy-1' }]);
  });
});
