import { describe, expect, test } from 'bun:test';
import type { EscalationPolicySummary, WorkerOrgOperation } from '@harnesys/contracts';
import type { CapabilityScope } from 'harnesys';
import { RelayBoardPort } from './relay-board.port.ts';

const SCOPE: CapabilityScope = {
  orgId: 'org-1',
  agentId: 'agent-1',
  sourceIds: [],
  threadId: 'thread-1',
};

const BOARD = {
  id: 'board-1',
  orgId: 'org-1',
  name: 'Board',
  description: '',
  color: '#000',
  icon: 'board',
  status: 'active' as const,
  departmentId: null,
  archivedAt: null,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  statuses: [],
  rules: [],
};

const POLICY: EscalationPolicySummary = {
  id: 'policy-1',
  name: 'Board watchdog: blocked',
  event: 'issue.status_aged',
  departmentId: null,
  boardId: 'board-1',
  statuses: ['blocked'],
};

const STEPS = [
  {
    afterMinutes: 240,
    target: { kind: 'org-role' as const, role: 'owner' as const },
    action: { kind: 'notify' as const },
  },
];

function capturing(result: unknown, seen: WorkerOrgOperation[]): RelayBoardPort {
  return new RelayBoardPort(async (operation) => {
    seen.push(operation);
    return result;
  });
}

describe('relay board operation payloads', () => {
  test('createBoard forwards maxRunsPerStatus to the host', async () => {
    const seen: WorkerOrgOperation[] = [];
    const board = await capturing({ board: { ...BOARD, maxRunsPerStatus: 7 } }, seen).createBoard({
      name: 'Board',
      template: 'dev',
      maxRunsPerStatus: 7,
    });
    expect(board).toMatchObject({ id: 'board-1', maxRunsPerStatus: 7 });
    expect(seen[0]).toMatchObject({
      kind: 'issue.createBoard',
      body: { name: 'Board', template: 'dev', maxRunsPerStatus: 7 },
    });
  });

  test('updateBoard forwards maxRunsPerStatus and maps null to the board default', async () => {
    const seen: WorkerOrgOperation[] = [];
    const port = capturing({ board: BOARD }, seen);
    await port.updateBoard('board-1', { maxRunsPerStatus: 5 });
    await port.updateBoard('board-1', { maxRunsPerStatus: null });
    expect(seen[0]).toMatchObject({
      kind: 'issue.updateBoard',
      boardId: 'board-1',
      body: { maxRunsPerStatus: 5 },
    });
    expect(seen[1]).toMatchObject({
      kind: 'issue.updateBoard',
      boardId: 'board-1',
      body: { maxRunsPerStatus: 10 },
    });
  });

  test('setBoardWatchdog returns the summary the worker handler sends, not a wrapped object', async () => {
    const seen: WorkerOrgOperation[] = [];
    const port = capturing(POLICY, seen);
    const result = await port.setBoardWatchdog(SCOPE, 'board-1', {
      statuses: ['blocked'],
      steps: STEPS,
    });
    expect(result).toEqual(POLICY);
    expect(result.id).toBe('policy-1');
    expect(seen[0]).toMatchObject({
      kind: 'issue.setBoardWatchdog',
      boardId: 'board-1',
      body: { statuses: ['blocked'], enabled: true, steps: STEPS },
    });
  });
});
