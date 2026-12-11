import { describe, expect, test } from 'bun:test';
import type { CapabilityScope } from '../../domain/pack.ts';
import type { BoardWatchdogSetInput } from '../../ports/board-watchdog.ts';
import type { ToolDefinition } from '../../ports/tools.ts';
import { createBoardWatchdogTools } from './board-watchdog-tools.ts';
import { issuesCapability } from './index.ts';

const scope: CapabilityScope = {
  orgId: 'org-1',
  agentId: 'agent-1',
  hostId: 'host-1',
  sourceIds: [],
  threadId: 'thread-1',
};

const VALID_INPUT = {
  boardId: '9f1c2b3e-1111-4111-8111-111111111111',
  statuses: ['blocked'],
  steps: [
    {
      afterMinutes: 240,
      target: { kind: 'org-role', role: 'owner' },
      action: { kind: 'notify' },
    },
  ],
};

describe('board_watchdog_set tool surface', () => {
  test('the issues pack exposes the watchdog but never a global escalation policy list', () => {
    const names = issuesCapability.meta.tools.map((entry) => entry.name);
    expect(names).toContain('board_watchdog_set');
    for (const name of names) {
      expect(name.startsWith('org_escalation')).toBe(false);
      expect(name.includes('escalation_policy_list')).toBe(false);
    }
  });

  test('forwards the board-scoped input to the port with the caller scope', async () => {
    const calls: {
      scope: CapabilityScope;
      boardId: string;
      input: BoardWatchdogSetInput;
      policyId?: string;
    }[] = [];
    const tool = watchdogTool(
      createBoardWatchdogTools({
        watchdog: {
          setBoardWatchdog: async (
            callScope: CapabilityScope,
            boardId: string,
            input: BoardWatchdogSetInput,
            policyId?: string,
          ) => {
            calls.push({ scope: callScope, boardId, input, policyId });
            return {
              id: 'policy-1',
              name: 'Board watchdog: blocked',
              event: 'issue.status_aged',
              departmentId: null,
              boardId,
              statuses: input.statuses,
            };
          },
        } as never,
        resolveScope: () => scope,
      }),
    );
    const result = (await tool.execute({ ...VALID_INPUT }, {} as never)) as {
      boardId: string;
      policy: { id: string; boardId: string };
    };
    expect(result.boardId).toBe(VALID_INPUT.boardId);
    expect(result.policy.id).toBe('policy-1');
    expect(calls).toHaveLength(1);
    expect(calls[0]?.scope).toBe(scope);
    expect(calls[0]?.boardId).toBe(VALID_INPUT.boardId);
    expect(calls[0]?.input.statuses).toEqual(['blocked']);
    expect(calls[0]?.policyId).toBeUndefined();
  });

  test('refuses input without a board or with an empty status set', async () => {
    const tool = watchdogTool(
      createBoardWatchdogTools({ watchdog: {} as never, resolveScope: () => scope }),
    );
    expect(
      await tool.execute({ statuses: ['blocked'], steps: VALID_INPUT.steps }, {} as never),
    ).toMatchObject({
      error: expect.stringContaining('boardId'),
    });
    expect(
      await tool.execute({ boardId: VALID_INPUT.boardId, steps: VALID_INPUT.steps }, {} as never),
    ).toMatchObject({
      error: expect.stringContaining('statuses'),
    });
    expect(await tool.execute({ ...VALID_INPUT, statuses: [] }, {} as never)).toMatchObject({
      error: expect.stringContaining('statuses'),
    });
  });

  test('passes policyId through for edits', async () => {
    let seenPolicyId: string | undefined;
    const tool = watchdogTool(
      createBoardWatchdogTools({
        watchdog: {
          setBoardWatchdog: async (
            _scope: CapabilityScope,
            _boardId: string,
            _input: BoardWatchdogSetInput,
            policyId?: string,
          ) => {
            seenPolicyId = policyId;
            return {
              id: 'policy-1',
              name: 'w',
              event: 'issue.status_aged',
              departmentId: null,
              boardId: _boardId,
              statuses: [],
            };
          },
        } as never,
        resolveScope: () => scope,
      }),
    );
    await tool.execute(
      { ...VALID_INPUT, policyId: '9f1c2b3e-2222-4222-8222-222222222222' },
      {} as never,
    );
    expect(seenPolicyId).toBe('9f1c2b3e-2222-4222-8222-222222222222');
  });
});

function watchdogTool(tools: ToolDefinition[]): ToolDefinition {
  const tool = tools.find((entry) => entry.name === 'board_watchdog_set');
  if (tool === undefined) {
    throw new Error('missing board_watchdog_set tool');
  }
  return tool;
}
