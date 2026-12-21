import { describe, expect, test } from 'bun:test';
import type { IssueExportResponse } from '@harnesys/contracts';
import type { CapabilityScope } from '../../domain/pack.ts';
import { ManagerObservationPort } from '../../ports/manager-observation.ts';
import { createManagerTools } from './create-manager-tools.ts';

const scope: CapabilityScope = {
  orgId: 'org-1',
  agentId: 'agent-9',
  sourceIds: [],
  threadId: 'thread-1',
};

const ctx = { cwd: '/tmp', paths: { allow: [] }, agentId: 'agent-9' };

class FakeObservation extends ManagerObservationPort {
  pulseScopes: CapabilityScope[] = [];
  usageCalls: Array<{
    scope: CapabilityScope;
    query: { from?: string; to?: string; groupBy?: 'day' | 'agent' | 'issue' | 'run' };
  }> = [];
  exportCalls: Array<{
    scope: CapabilityScope;
    query: {
      boardId: string;
      from: string;
      to: string;
      statusKey?: string;
      limit?: number;
      offset?: number;
    };
  }> = [];
  failure?: Error;

  async pulse(scope: CapabilityScope) {
    this.pulseScopes.push(scope);
    if (this.failure) {
      throw this.failure;
    }
    return {
      agents: [
        {
          agentId: 'agent-1',
          name: 'coder',
          role: 'coder',
          spentUsdToday: 1.5,
          budgetUsdDaily: 10,
          budgetPercent: 15,
        },
      ],
      failedThreads: [
        {
          threadId: 'thread-7',
          title: 'fix build',
          agentId: 'agent-1',
          agentName: 'coder',
          kind: 'work',
          lastError: 'boom',
          updatedAt: '2026-10-18T10:00:00Z',
        },
      ],
      pendingApprovals: 2,
      openIssues: 5,
      spendUsdToday: 1.5,
    };
  }

  async usage(
    scope: CapabilityScope,
    query: { from?: string; to?: string; groupBy?: 'day' | 'agent' | 'issue' | 'run' },
  ) {
    this.usageCalls.push({ scope, query });
    if (this.failure) {
      throw this.failure;
    }
    return {
      rows: [
        {
          key: '2026-10-18',
          inputTokens: 10,
          outputTokens: 20,
          costUsd: 0.5,
          unpriced: 0,
          zeroPriced: 1,
          runs: 2,
        },
      ],
      totalCostUsd: 0.5,
      totalRuns: 2,
    };
  }

  async exportIssues(
    scope: CapabilityScope,
    query: {
      boardId: string;
      from: string;
      to: string;
      statusKey?: string;
      limit?: number;
      offset?: number;
    },
  ): Promise<IssueExportResponse> {
    this.exportCalls.push({ scope, query });
    if (this.failure) {
      throw this.failure;
    }
    return {
      items: [
        {
          issueId: 'issue-1',
          boardId: query.boardId,
          title: 'Ship it',
          statusKey: 'todo',
          priority: 2,
          type: 'task',
          labels: [],
          assigneeAgentId: null,
          createdAt: query.from,
          updatedAt: query.to,
          closedAt: null,
          archivedAt: null,
          fireTrail: [],
          comments: [],
          attachments: [],
          runs: [],
          costUsd: 0,
        },
      ],
      rowsTotal: 1,
      from: query.from,
      to: query.to,
    };
  }
}

function toolMap(observation: FakeObservation) {
  return new Map(
    createManagerTools({ observation, resolveScope: () => scope }).map((t) => [t.name, t]),
  );
}

describe('manager pack tools', () => {
  test('registers manager tools in the manager group', () => {
    const tools = createManagerTools({
      observation: new FakeObservation(),
      resolveScope: () => scope,
    });
    expect(tools.map((t) => t.name)).toEqual(['manager_pulse', 'usage_report', 'issue_export']);
    for (const t of tools) {
      expect(t.group).toBe('manager');
      expect(t.description.trim().length).toBeGreaterThan(0);
    }
  });

  test('manager_pulse calls pulse with resolved scope and no input', async () => {
    const observation = new FakeObservation();
    const byName = toolMap(observation);
    const result = await byName.get('manager_pulse')?.execute({}, ctx);
    expect(observation.pulseScopes).toEqual([scope]);
    expect(result).toEqual({
      agents: [
        {
          agentId: 'agent-1',
          name: 'coder',
          role: 'coder',
          spentUsdToday: 1.5,
          budgetUsdDaily: 10,
          budgetPercent: 15,
        },
      ],
      failedThreads: [
        {
          threadId: 'thread-7',
          title: 'fix build',
          agentId: 'agent-1',
          agentName: 'coder',
          kind: 'work',
          lastError: 'boom',
          updatedAt: '2026-10-18T10:00:00Z',
        },
      ],
      pendingApprovals: 2,
      openIssues: 5,
      spendUsdToday: 1.5,
    });
  });

  test('usage_report forwards parsed from/to/groupBy to the port', async () => {
    const observation = new FakeObservation();
    const byName = toolMap(observation);
    const result = await byName
      .get('usage_report')
      ?.execute({ from: '2026-10-01', to: '2026-10-18', groupBy: 'agent' }, ctx);
    expect(observation.usageCalls).toEqual([
      { scope, query: { from: '2026-10-01', to: '2026-10-18', groupBy: 'agent' } },
    ]);
    expect(result).toEqual({
      rows: [
        {
          key: '2026-10-18',
          inputTokens: 10,
          outputTokens: 20,
          costUsd: 0.5,
          unpriced: 0,
          zeroPriced: 1,
          runs: 2,
        },
      ],
      totalCostUsd: 0.5,
      totalRuns: 2,
    });
  });

  test('usage_report forwards run grouping and issue_export forwards the board window', async () => {
    const observation = new FakeObservation();
    const byName = toolMap(observation);
    const runs = await byName
      .get('usage_report')
      ?.execute({ groupBy: 'run', from: '2026-10-01', to: '2026-10-18' }, ctx);
    expect(runs).toEqual({
      rows: [
        {
          key: '2026-10-18',
          inputTokens: 10,
          outputTokens: 20,
          costUsd: 0.5,
          unpriced: 0,
          zeroPriced: 1,
          runs: 2,
        },
      ],
      totalCostUsd: 0.5,
      totalRuns: 2,
    });
    const exported = await byName.get('issue_export')?.execute(
      {
        boardId: 'board-1',
        from: '2026-12-01T00:00:00.000Z',
        to: '2026-12-02T00:00:00.000Z',
        statusKey: 'todo',
        limit: 10,
        offset: 20,
      },
      ctx,
    );
    expect(observation.exportCalls).toEqual([
      {
        scope,
        query: {
          boardId: 'board-1',
          from: '2026-12-01T00:00:00.000Z',
          to: '2026-12-02T00:00:00.000Z',
          statusKey: 'todo',
          limit: 10,
          offset: 20,
        },
      },
    ]);
    expect(exported).toMatchObject({ rowsTotal: 1, items: [{ issueId: 'issue-1' }] });
  });

  test('usage_report paginates rows and keeps sparse metadata for small defaults', async () => {
    class ManyRowsObservation extends FakeObservation {
      override async usage(
        scope: CapabilityScope,
        query: { from?: string; to?: string; groupBy?: 'day' | 'agent' | 'issue' | 'run' },
      ) {
        this.usageCalls.push({ scope, query });
        const rows = Array.from({ length: 101 }, (_, index) => ({
          key: `run-${String(index)}`,
          inputTokens: 1,
          outputTokens: 2,
          costUsd: 0.01,
          unpriced: 0,
          zeroPriced: 0,
          runs: 1,
        }));
        return { rows, totalCostUsd: 1.01, totalRuns: 101 };
      }
    }
    const observation = new ManyRowsObservation();
    const byName = toolMap(observation);

    const capped = (await byName.get('usage_report')?.execute({ groupBy: 'run' }, ctx)) as {
      rows: Array<{ key: string }>;
      totalCostUsd: number;
      totalRuns: number;
      count?: number;
      total?: number;
      offset?: number;
      limit?: number;
      nextOffset?: number;
    };
    expect(capped.rows).toHaveLength(100);
    expect(capped).toMatchObject({
      totalCostUsd: 1.01,
      totalRuns: 101,
      count: 100,
      total: 101,
      offset: 0,
      limit: 100,
      nextOffset: 100,
    });

    const explicit = (await byName
      .get('usage_report')
      ?.execute({ groupBy: 'run', limit: 2, offset: 1 }, ctx)) as {
      rows: Array<{ key: string }>;
      count: number;
      total: number;
      offset: number;
      limit: number;
      nextOffset?: number;
    };
    expect(explicit.rows.map((row) => row.key)).toEqual(['run-1', 'run-2']);
    expect(explicit).toMatchObject({ count: 2, total: 101, offset: 1, limit: 2, nextOffset: 3 });

    const small = await new FakeObservation().usage(scope, {});
    expect(small.rows).toHaveLength(1);
    const single = (await toolMap(new FakeObservation())
      .get('usage_report')
      ?.execute({ groupBy: 'day' }, ctx)) as Record<string, unknown>;
    expect(single).toEqual({
      rows: small.rows,
      totalCostUsd: 0.5,
      totalRuns: 2,
    });
  });

  test('issue_export rejects a call without the mandatory board window', async () => {
    const byName = toolMap(new FakeObservation());
    const missingWindow = await byName.get('issue_export')?.execute({ boardId: 'board-1' }, ctx);
    const missingBoard = await byName
      .get('issue_export')
      ?.execute({ from: '2026-12-01', to: '2026-12-02' }, ctx);
    expect(missingWindow).toEqual({ error: 'boardId, from and to are required for issue_export' });
    expect(missingBoard).toEqual({ error: 'boardId, from and to are required for issue_export' });
  });

  test('port errors become { error: message } results', async () => {
    const observation = new FakeObservation();
    observation.failure = new Error('observation unavailable');
    const byName = toolMap(observation);
    const pulse = await byName.get('manager_pulse')?.execute({}, ctx);
    const usage = await byName.get('usage_report')?.execute({ groupBy: 'day' }, ctx);
    expect(pulse).toEqual({ error: 'observation unavailable' });
    expect(usage).toEqual({ error: 'observation unavailable' });
  });
});
