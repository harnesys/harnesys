import { describe, expect, test } from 'bun:test';
import type { EscalationIssuePreview } from '@harnesys/contracts';
import type { CapabilityScope } from '../../domain/pack.ts';
import type {
  IssueEscalationFireInput,
  IssueEscalationPreviewInput,
  IssueTrackerPort,
} from '../../ports/issue-tracker.ts';
import type { ToolDefinition } from '../../ports/tools.ts';
import { createIssueEscalationTools } from './create-issue-escalation-tools.ts';

const scope: CapabilityScope = {
  orgId: 'org-1',
  agentId: 'agent-1',
  hostId: 'host-1',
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
  targets: [
    {
      id: 'actor-1',
      kind: 'user',
      displayName: 'Ada',
      handle: 'ada',
      avatar: 'data:image/png;base64,AAAA',
      color: null,
      status: 'active',
    },
  ],
  reason: null,
  options: [],
  advance: null,
};

interface Captured {
  previews: Array<{ issueId: string; input?: IssueEscalationPreviewInput }>;
  fires: Array<{ issueId: string; input: IssueEscalationFireInput }>;
}

function fakeIssues(captured: Captured, noPending = false): IssueTrackerPort {
  return {
    previewEscalation: async (
      _scope: CapabilityScope,
      issueId: string,
      input?: IssueEscalationPreviewInput,
    ) => {
      captured.previews.push({ issueId, ...(input === undefined ? {} : { input }) });
      return preview;
    },
    fireEscalation: async (
      _scope: CapabilityScope,
      issueId: string,
      input: IssueEscalationFireInput,
    ) => {
      captured.fires.push({ issueId, input });
      if (noPending) {
        return {
          fired: false,
          preview: {
            ...preview,
            step: null,
            reason: 'Every step for the current anchor has already fired',
            options: ['reassign', 'edit-policy'],
          },
          noPendingStep: {
            reason: 'Every step for the current anchor has already fired',
            options: ['reassign', 'edit-policy'],
            policyId: 'policy-1',
            event: 'issue.unassigned' as const,
            anchorAt: '2026-12-03T00:00:00.000Z',
          },
        };
      }
      return {
        fired: true,
        preview,
        event: {
          id: 'event-1',
          orgId: 'org-1',
          policyId: 'policy-1',
          policyName: 'Default unassigned',
          stepId: 'step-1',
          stepPosition: 0,
          subjectKind: 'issue' as const,
          subjectId: 'issue-1',
          anchorAt: '2026-12-03T00:00:00.000Z',
          state: 'done' as const,
          attempts: 1,
          actionKind: 'notify' as const,
          targetActorId: null,
          detail: 'notified:1:0',
          lastError: null,
          claimedAt: '2026-12-03T00:00:00.000Z',
          finishedAt: '2026-12-03T00:00:01.000Z',
        },
        skipped: [],
      };
    },
  } as never;
}

function toolOf(tools: ToolDefinition[]): ToolDefinition {
  const found = tools.find((entry) => entry.name === 'issue_escalate');
  if (!found) {
    throw new Error('missing issue_escalate');
  }
  return found;
}

function build(captured: Captured, noPending = false): ToolDefinition {
  return toolOf(
    createIssueEscalationTools({
      issues: fakeIssues(captured, noPending),
      resolveScope: () => scope,
    }),
  );
}

describe('issue_escalate tool', () => {
  test('defaults to preview and never fires', async () => {
    const captured: Captured = { previews: [], fires: [] };
    const result = (await build(captured).execute({ issueId: 'issue-1' }, {} as never)) as {
      fired: boolean;
      preview: EscalationIssuePreview;
    };
    expect(captured.fires).toHaveLength(0);
    expect(captured.previews).toEqual([{ issueId: 'issue-1', input: {} }]);
    expect(result.fired).toBe(false);
    expect(result.preview.step?.id).toBe('step-1');
  });

  test('fire without confirm is refused and does not call the port', async () => {
    const captured: Captured = { previews: [], fires: [] };
    const result = (await build(captured).execute(
      { issueId: 'issue-1', fire: true },
      {} as never,
    )) as { error: string };
    expect(result.error).toContain('confirm=true');
    expect(captured.previews).toHaveLength(0);
    expect(captured.fires).toHaveLength(0);
  });

  test('confirm fires through fireEscalation with confirm=true', async () => {
    const captured: Captured = { previews: [], fires: [] };
    const result = (await build(captured).execute(
      { issueId: 'issue-1', fire: true, confirm: true, event: 'issue.stalled' },
      {} as never,
    )) as { fired: boolean; event: { id: string } };
    expect(captured.previews).toHaveLength(0);
    expect(captured.fires).toEqual([
      {
        issueId: 'issue-1',
        input: { confirm: true, event: 'issue.stalled' },
      },
    ]);
    expect(result.fired).toBe(true);
    expect(result.event.id).toBe('event-1');
  });

  test('confirm alone is an explicit fire request', async () => {
    const captured: Captured = { previews: [], fires: [] };
    const result = (await build(captured).execute(
      { issueId: 'issue-1', confirm: true },
      {} as never,
    )) as { fired: boolean };
    expect(captured.fires).toHaveLength(1);
    expect(captured.fires[0]?.input).toEqual({ confirm: true });
    expect(result.fired).toBe(true);
  });

  test('advance is opt-in, requires confirm and reaches fireEscalation', async () => {
    const captured: Captured = { previews: [], fires: [] };
    const refused = (await build(captured).execute(
      { issueId: 'issue-1', fire: true, advance: true },
      {} as never,
    )) as { error: string };
    expect(refused.error).toContain('confirm=true');
    expect(captured.fires).toHaveLength(0);
    const result = (await build(captured).execute(
      { issueId: 'issue-1', confirm: true, advance: true },
      {} as never,
    )) as { fired: boolean; skipped: unknown[] };
    expect(captured.fires).toEqual([
      {
        issueId: 'issue-1',
        input: { confirm: true, advance: true },
      },
    ]);
    expect(result.fired).toBe(true);
    expect(result.skipped).toEqual([]);
  });

  test('a no-pending-step result carries the reason and reassignment option', async () => {
    const captured: Captured = { previews: [], fires: [] };
    const result = (await build(captured, true).execute(
      { issueId: 'issue-1', confirm: true },
      {} as never,
    )) as {
      fired: boolean;
      event?: unknown;
      noPendingStep: { reason: string; options: string[] };
    };
    expect(result.fired).toBe(false);
    expect(result.event).toBeUndefined();
    expect(result.noPendingStep.reason).toContain('already fired');
    expect(result.noPendingStep.options).toContain('reassign');
  });

  test('an invalid or approval event override is rejected before the port call', async () => {
    const captured: Captured = { previews: [], fires: [] };
    const tool = build(captured);
    const approval = (await tool.execute(
      { issueId: 'issue-1', event: 'approval.pending' },
      {} as never,
    )) as { error: string };
    const unknown = (await tool.execute(
      { issueId: 'issue-1', event: 'issue.departed' },
      {} as never,
    )) as { error: string };
    expect(approval.error).toContain('approval.pending does not apply to an issue');
    expect(unknown.error).toContain('issue_escalate event must be one of');
    expect(captured.previews).toHaveLength(0);
    expect(captured.fires).toHaveLength(0);
  });
});

describe('issue_escalate tool payload', () => {
  test('preview targets carry no avatar-bearing actor refs', async () => {
    const captured: Captured = { previews: [], fires: [] };
    const result = (await build(captured).execute({ issueId: 'issue-1' }, {} as never)) as {
      preview: { targets: unknown };
    };
    expect(JSON.stringify(result)).not.toContain('avatar');
    expect(result.preview.targets).toEqual([
      { id: 'actor-1', kind: 'user', displayName: 'Ada', handle: 'ada' },
    ]);
  });

  test('a confirmed fire result preview targets carry no avatar-bearing refs', async () => {
    const captured: Captured = { previews: [], fires: [] };
    const result = await build(captured).execute(
      { issueId: 'issue-1', fire: true, confirm: true },
      {} as never,
    );
    expect(JSON.stringify(result)).not.toContain('avatar');
  });
});
