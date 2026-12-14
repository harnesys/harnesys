import { describe, expect, test } from 'bun:test';
import { BOARD_TEMPLATES } from '@harnesys/contracts';
import type { BoardRuleRecord, IssueBoardRecord } from '../../domain/issue/board.ts';
import type { IssueDependencyRecord } from '../../domain/issue/issue.ts';
import { IssueDependencyRepositoryPort } from '../../domain/issue/issue-dependency-repository.port.ts';
import { MemoryBoards, MemoryIssues, MemoryLabels } from './create-issue.use-case.fakes.ts';
import { issueRecord } from './dispatch-issue-execution.fakes.ts';
import { resolveGuardFailures } from './issue-guards.ts';

const ORG = 'org-1';
const NOW = '2026-01-01T00:00:00.000Z';
const RULE_ID = '22222222-2222-2222-2222-222222222222';

function board(rules: BoardRuleRecord[]): IssueBoardRecord {
  return {
    id: 'board-1',
    orgId: ORG,
    name: 'Board',
    description: '',
    color: '#000000',
    icon: 'box',
    status: 'active',
    archivedAt: null,
    createdAt: NOW,
    updatedAt: NOW,
    statuses: BOARD_TEMPLATES.dev.statuses.map((status) => ({ ...status })),
    rules,
  } as IssueBoardRecord;
}

function blockerRule(): BoardRuleRecord {
  return {
    id: RULE_ID,
    trigger: { type: 'status_entered', statusKey: 'todo' },
    conditions: [],
    guards: [{ check: { type: 'no_open_blockers' }, onFail: 'block' }],
    actions: [{ type: 'assign', target: { kind: 'actor', actorId: 'actor-agent-1' } }],
    position: 0,
    enabled: true,
    createdByUserId: null,
    createdByActorId: null,
    createdAt: NOW,
  };
}

function blockingRow(): IssueDependencyRecord {
  return {
    orgId: ORG,
    issueId: 'issue-1',
    dependsOnIssueId: 'issue-2',
    type: 'blocks',
    createdAt: NOW,
  };
}

class CountingDependencies extends IssueDependencyRepositoryPort {
  calls = 0;

  constructor(private readonly rows: IssueDependencyRecord[]) {
    super();
  }

  async listAll(): Promise<IssueDependencyRecord[]> {
    this.calls += 1;
    return this.rows;
  }

  listByIssue(): never {
    throw new Error('not used');
  }

  listDependents(): never {
    throw new Error('not used');
  }

  insert(): never {
    throw new Error('not used');
  }

  async delete(): Promise<void> {}
}

function scenario(input: {
  blockerClosedAt: string | null;
  blockerArchivedAt?: string | null;
  blockerStatusKey?: string;
  snapshot?: IssueDependencyRecord[];
}) {
  const rules = [blockerRule()];
  const dependent = issueRecord({ id: 'issue-1', statusKey: 'todo' });
  const issues = new MemoryIssues();
  issues.rows.set(dependent.id, dependent);
  issues.rows.set(
    'issue-2',
    issueRecord({
      id: 'issue-2',
      statusKey: input.blockerStatusKey ?? 'todo',
      closedAt: input.blockerClosedAt,
      archivedAt: input.blockerArchivedAt ?? null,
    }),
  );
  const dependencies = new CountingDependencies([blockingRow()]);
  const resolve = () =>
    resolveGuardFailures({
      orgId: ORG,
      issue: dependent,
      board: board(rules),
      ruleId: RULE_ID,
      ...(input.snapshot === undefined ? {} : { dependencies: input.snapshot }),
      ports: {
        issues,
        boards: new MemoryBoards(board(rules)),
        labels: new MemoryLabels(),
        dependencies,
      },
    });
  return { resolve, dependencies };
}

describe('resolveGuardFailures closed blockers', () => {
  test('a blocker closed by closedAt releases the dependent', async () => {
    const { resolve } = scenario({ blockerClosedAt: NOW });
    expect(await resolve()).toEqual([]);
  });

  test('a blocker archived in a started column releases the dependent', async () => {
    const { resolve } = scenario({
      blockerClosedAt: null,
      blockerArchivedAt: NOW,
      blockerStatusKey: 'doing',
    });
    expect(await resolve()).toEqual([]);
  });

  test('a blocker without closedAt still blocks', async () => {
    const { resolve } = scenario({ blockerClosedAt: null });
    const failures = await resolve();
    expect(failures).toHaveLength(1);
    expect(failures[0]?.onFail).toBe('block');
  });

  test('a supplied dependency snapshot skips the repository read', async () => {
    const withSnapshot = scenario({ blockerClosedAt: null, snapshot: [blockingRow()] });
    await withSnapshot.resolve();
    expect(withSnapshot.dependencies.calls).toBe(0);

    const withoutSnapshot = scenario({ blockerClosedAt: null });
    await withoutSnapshot.resolve();
    expect(withoutSnapshot.dependencies.calls).toBe(1);
  });
});
