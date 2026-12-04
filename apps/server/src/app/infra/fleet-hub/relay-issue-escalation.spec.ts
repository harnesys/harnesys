import { describe, expect, test } from 'bun:test';
import type {
  EscalationEventPublic,
  EscalationIssuePreview,
  WorkerOrgOperation,
} from '@harnesys/contracts';
import type { CapabilityScope } from 'harnesys';
import { RelayIssueEscalation } from './relay-issue-escalation.ts';

const ORG = 'org-1';
const ISSUE_ID = '11111111-1111-4111-8111-111111111111';
const POLICY_ID = '22222222-2222-4222-8222-222222222222';
const STEP_ID = '33333333-3333-4333-8333-333333333333';
const ANCHOR = '2026-12-04T00:00:00.000Z';

const SCOPE: CapabilityScope = {
  orgId: ORG,
  agentId: 'agent-1',
  sourceIds: [],
  threadId: 'thread-1',
};

const PREVIEW: EscalationIssuePreview = {
  issueId: ISSUE_ID,
  event: 'issue.unassigned',
  policy: null,
  anchorAt: ANCHOR,
  step: null,
  targets: [],
  reason: null,
  options: [],
  advance: null,
};

function escalationEvent(
  id: string,
  state: 'done' | 'skipped',
  stepPosition: number,
): EscalationEventPublic {
  return {
    id,
    orgId: ORG,
    policyId: POLICY_ID,
    policyName: 'Ops',
    stepId: STEP_ID,
    stepPosition,
    subjectKind: 'issue',
    subjectId: ISSUE_ID,
    anchorAt: ANCHOR,
    state,
    attempts: 1,
    actionKind: 'notify',
    targetActorId: null,
    detail: state === 'skipped' ? 'manual-skip:no-target' : null,
    lastError: null,
    claimedAt: ANCHOR,
    finishedAt: ANCHOR,
  };
}

function escalationBody(operation: WorkerOrgOperation | undefined) {
  if (operation?.kind !== 'issue.escalate') {
    throw new Error('expected issue.escalate operation');
  }
  return operation.body;
}

describe('RelayIssueEscalation', () => {
  test('advance=true reaches the host and skipped events are returned', async () => {
    const posted: WorkerOrgOperation[] = [];
    const fired = escalationEvent('44444444-4444-4444-8444-444444444444', 'done', 1);
    const skipped = escalationEvent('55555555-5555-4555-8555-555555555555', 'skipped', 0);
    const relay = new RelayIssueEscalation(async (operation) => {
      posted.push(operation);
      return { preview: PREVIEW, event: fired, skipped: [skipped] };
    });

    const result = await relay.fire(SCOPE, ISSUE_ID, { confirm: true, advance: true });

    expect(posted).toHaveLength(1);
    expect(escalationBody(posted[0])).toEqual({ confirm: true, advance: true });
    expect(result).toEqual({ fired: true, preview: PREVIEW, event: fired, skipped: [skipped] });
    expect(Object.keys(result).sort()).toEqual(['event', 'fired', 'preview', 'skipped']);
  });

  test('omitted advance defaults to false and old hosts without skipped return []', async () => {
    const posted: WorkerOrgOperation[] = [];
    const fired = escalationEvent('44444444-4444-4444-8444-444444444444', 'done', 0);
    const relay = new RelayIssueEscalation(async (operation) => {
      posted.push(operation);
      return { preview: PREVIEW, event: fired };
    });

    const result = await relay.fire(SCOPE, ISSUE_ID, { confirm: true });

    expect(posted).toHaveLength(1);
    expect(escalationBody(posted[0])).toEqual({ confirm: true, advance: false });
    expect(result).toEqual({ fired: true, preview: PREVIEW, event: fired, skipped: [] });
  });
});
