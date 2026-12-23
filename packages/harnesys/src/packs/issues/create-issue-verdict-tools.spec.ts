import { describe, expect, test } from 'bun:test';
import type { IssueVerdictResult } from '@harnesys/contracts';
import type { CapabilityScope } from '../../domain/pack.ts';
import type { IssueVerdictInput } from '../../ports/issue-tracker.ts';
import type { ToolContext, ToolDefinition } from '../../ports/tools.ts';
import { createIssueRuleTools } from './create-issue-rule-tools.ts';
import { createIssueTools } from './create-issue-tools.ts';
import { createIssueVerdictTools } from './create-issue-verdict-tools.ts';
import { issuesCapability } from './index.ts';

const scope: CapabilityScope = {
  orgId: 'org-1',
  agentId: 'agent-1',
  hostId: 'host-1',
  sourceIds: [],
  threadId: 'thread-1',
};

const ISSUE = '11111111-1111-4111-8111-111111111111';

const RESULT: IssueVerdictResult = {
  issueId: ISSUE,
  runId: 'run-1',
  verdict: 'approved',
  recordedAt: '2026-12-13T00:00:00.000Z',
  notePosted: true,
  commentId: 'comment-1',
};

interface Captured {
  issueId: string;
  input: IssueVerdictInput;
  scope: CapabilityScope;
}

function harness(captured: Captured[]) {
  const issues = {
    recordVerdict: async (
      callScope: CapabilityScope,
      issueId: string,
      input: IssueVerdictInput,
    ) => {
      captured.push({ scope: callScope, issueId, input });
      return RESULT;
    },
  } as never;
  const tools = createIssueVerdictTools({ issues, resolveScope: () => scope });
  const verdict = tools.find((entry) => entry.name === 'issue_verdict');
  if (!verdict) {
    throw new Error('missing tool issue_verdict');
  }
  return { issues, tool: verdict };
}

function context(runId?: string): ToolContext {
  return { cwd: '/tmp', paths: { allow: [] }, ...(runId === undefined ? {} : { runId }) };
}

async function execute(
  tool: ToolDefinition,
  input: unknown,
  ctx: ToolContext = context('run-1'),
): Promise<unknown> {
  return await tool.execute(input, ctx);
}

describe('issue_verdict tool', () => {
  test('is a write that records the run verdict, the note and the caller scope', async () => {
    const captured: Captured[] = [];
    const { tool } = harness(captured);
    expect(tool.sideEffect).toBe('write');

    const result = await execute(tool, {
      issueId: ISSUE,
      verdict: 'approved',
      note: '  looks good  ',
    });

    expect(result).toEqual(RESULT);
    expect(captured).toEqual([
      {
        scope,
        issueId: ISSUE,
        input: { runId: 'run-1', verdict: 'approved', note: 'looks good' },
      },
    ]);
  });

  test('omits an absent or blank note', async () => {
    const captured: Captured[] = [];
    const { tool } = harness(captured);
    await execute(tool, { issueId: ISSUE, verdict: 'won' });
    await execute(tool, { issueId: ISSUE, verdict: 'lost', note: '   ' });
    expect(captured.map((entry) => entry.input)).toEqual([
      { runId: 'run-1', verdict: 'won' },
      { runId: 'run-1', verdict: 'lost' },
    ]);
  });

  test('needs the harness run id, not a model-provided one', async () => {
    const captured: Captured[] = [];
    const { tool } = harness(captured);
    const result = await execute(
      tool,
      { issueId: ISSUE, verdict: 'approved', runId: 'run-9' },
      context(undefined),
    );
    expect(result).toEqual({
      error:
        'issue_verdict requires an active run context: it records the result of the current run and has no run id',
    });
    expect(captured).toEqual([]);
  });

  test('rejects a malformed verdict before calling the port', async () => {
    const captured: Captured[] = [];
    const { tool } = harness(captured);
    const result = (await execute(tool, { issueId: ISSUE, verdict: 'Approved' })) as {
      error: string;
    };
    expect(result.error.toLowerCase()).toContain('pattern');
    expect(captured).toEqual([]);
  });

  test('is declared in the issues pack meta and exposed by createIssueTools', () => {
    const names = issuesCapability.meta.tools.map((entry) => entry.name);
    expect(names).toContain('issue_verdict');
    const created = createIssueTools({
      issues: {} as never,
      resolveScope: () => scope,
    });
    expect(created.map((entry) => entry.name)).toContain('issue_verdict');
    const meta = issuesCapability.meta.tools.find((entry) => entry.name === 'issue_verdict');
    expect(meta?.description).toContain('business result');
    expect(meta?.description).toContain('does not move');
  });

  test('board_rule_save accepts a run_settled verdict filter and a no-verdict branch', () => {
    const save = createIssueRuleTools({
      issues: {} as never,
      resolveScope: () => scope,
    }).find((entry) => entry.name === 'board_rule_save');
    if (!save) {
      throw new Error('missing tool board_rule_save');
    }
    const trigger = save.input.properties?.trigger;
    expect(trigger?.properties?.verdicts).toMatchObject({
      type: 'array',
      minItems: 1,
      maxItems: 20,
      uniqueItems: true,
      items: { type: 'string', pattern: '^[a-z0-9][a-z0-9_-]{0,38}$' },
    });
    expect(trigger?.properties?.noVerdict).toEqual({
      type: 'boolean',
      description:
        'run_settled, script_settled and workflow_settled: fire only when the settled run or script recorded no verdict, or the settled workflow recorded none. Excludes verdicts.',
    });
    expect(trigger?.properties?.verdicts?.description).toContain('Excludes noVerdict');
    expect(trigger?.properties?.noVerdict?.description).toContain('Excludes verdicts');
    expect(save.description).toContain('script_settled');
  });
});
