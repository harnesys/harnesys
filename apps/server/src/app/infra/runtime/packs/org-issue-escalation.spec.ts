import { describe, expect, test } from 'bun:test';
import type { EscalationEventPublic, EscalationIssuePreview } from '@harnesys/contracts';
import type { CapabilityScope } from 'harnesys';
import type { EscalateIssueRequest } from '../../../application/escalation/escalate-issue.use-case.ts';
import {
  EscalationNoPendingStep,
  EscalationTargetUnresolved,
} from '../../../domain/escalation/escalation.error.ts';
import { OrgIssueEscalation } from './org-issue-escalation.ts';

const scope: CapabilityScope = {
  orgId: 'org-1',
  agentId: 'agent-1',
  sourceIds: [],
  threadId: 'thread-1',
};

const preview: EscalationIssuePreview = {
  issueId: 'issue-1',
  event: 'issue.unassigned',
  policy: {
    id: 'policy-1',
    name: 'Default unassigned',
    event: 'issue.unassigned',
    departmentId: null,
  },
  anchorAt: '2026-12-03T00:00:00.000Z',
  step: {
    id: 'step-1',
    policyId: 'policy-1',
    position: 0,
    afterMinutes: 120,
    target: { kind: 'subject-lead' },
    action: { kind: 'notify' },
  },
  targets: [],
  reason: null,
  options: [],
  advance: null,
};

const firedEvent: EscalationEventPublic = {
  id: 'event-1',
  orgId: 'org-1',
  policyId: 'policy-1',
  policyName: 'Default unassigned',
  stepId: 'step-1',
  stepPosition: 0,
  subjectKind: 'issue',
  subjectId: 'issue-1',
  anchorAt: '2026-12-03T00:00:00.000Z',
  state: 'done',
  attempts: 1,
  actionKind: 'notify',
  targetActorId: null,
  detail: 'notified:1:0',
  lastError: null,
  claimedAt: '2026-12-03T00:00:00.000Z',
  finishedAt: '2026-12-03T00:00:01.000Z',
};

describe('OrgIssueEscalation', () => {
  test('preview reads with confirm=false', async () => {
    const calls: EscalateIssueRequest[] = [];
    const escalation = new OrgIssueEscalation({
      execute: async (request: EscalateIssueRequest) => {
        calls.push(request);
        return { preview, event: null, skipped: [] };
      },
    } as never);
    const result = await escalation.preview(scope, 'issue-1', { event: 'issue.overdue' });
    expect(result).toEqual(preview);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.actorAgentId).toBe('agent-1');
    expect(calls[0]?.body).toEqual({ confirm: false, event: 'issue.overdue' });
  });

  test('fire uses the same use case with confirm=true and returns the claimed event', async () => {
    const calls: EscalateIssueRequest[] = [];
    const escalation = new OrgIssueEscalation({
      execute: async (request: EscalateIssueRequest) => {
        calls.push(request);
        return { preview, event: firedEvent, skipped: [] };
      },
    } as never);
    const result = await escalation.fire(scope, 'issue-1', { confirm: true });
    expect(calls[0]?.body).toEqual({ confirm: true });
    expect(result).toEqual({ fired: true, preview, event: firedEvent, skipped: [] });
  });

  test('a no-pending-step error becomes a typed result with the reason and reassignment option', async () => {
    const escalation = new OrgIssueEscalation({
      execute: async () => {
        throw new EscalationNoPendingStep('No escalation step is pending for this issue', {
          event: 'issue.unassigned',
          policyId: 'policy-1',
          reason: 'Every step for the current anchor has already fired; reassign the card',
          options: ['reassign', 'edit-policy'],
          preview: { ...preview, step: null },
        });
      },
    } as never);
    const result = await escalation.fire(scope, 'issue-1', { confirm: true });
    expect(result.fired).toBe(false);
    if (result.fired) {
      throw new Error('expected a no-pending-step result');
    }
    expect(result.noPendingStep).toEqual({
      reason: 'Every step for the current anchor has already fired; reassign the card',
      options: ['reassign', 'edit-policy'],
      policyId: 'policy-1',
      event: 'issue.unassigned',
      anchorAt: '2026-12-03T00:00:00.000Z',
    });
  });

  test('a departed target is rejected instead of reporting a fired event', async () => {
    const escalation = new OrgIssueEscalation({
      execute: async () => {
        throw new EscalationTargetUnresolved(
          'Assignee Ada is departed; pick an active teammate or another target',
          { issueId: 'issue-1', policyId: 'policy-1', stepId: 'step-1' },
        );
      },
    } as never);
    await expect(escalation.fire(scope, 'issue-1', { confirm: true })).rejects.toThrow('departed');
  });
});
