import { describe, expect, test } from 'bun:test';
import { AGENT_MAX_CONCURRENT_RUNS_CONFIG_KEY } from '@harnesys/contracts';
import type { AgentRecord } from '../../domain/agent/agent.ts';
import {
  RunAdmissionPort,
  type RunAdmissionRequest,
  type RunAdmissionUsage,
} from '../../domain/fleet/run-admission.port.ts';
import type { RunCapacityDecision } from '../../domain/fleet/run-capacity.ts';
import type { IssueBoardRecord } from '../../domain/issue/board.ts';
import type { IssueRecord } from '../../domain/issue/issue.ts';
import { OrgMachineStore } from '../../domain/machine/org-machine-store.port.ts';
import { OrgSettingsPort } from '../../domain/skills/org-settings.port.ts';
import { AdmitRunCapacityUseCase } from './admit-run-capacity.use-case.ts';

const ORG = 'org-1';
const BOARD = 'board-1';
const NOW = '2026-01-01T00:00:00.000Z';

class RecordingAdmission extends RunAdmissionPort {
  readonly requests: RunAdmissionRequest[] = [];
  decision: RunCapacityDecision = { kind: 'allowed' };

  async admit(input: RunAdmissionRequest): Promise<RunCapacityDecision> {
    this.requests.push(input);
    return this.decision;
  }

  async release(): Promise<void> {}

  async usage(): Promise<RunAdmissionUsage> {
    return { organization: 0, boards: new Map(), columns: new Map(), agents: new Map(), queued: 0 };
  }

  async reconcile(): Promise<void> {}
}

class StubSettings extends OrgSettingsPort {
  maxConcurrentRuns: number | null = null;

  get() {
    return settingsOf(this.maxConcurrentRuns);
  }

  async load() {
    return settingsOf(this.maxConcurrentRuns);
  }

  async set() {
    return settingsOf(this.maxConcurrentRuns);
  }

  evict(): void {}
}

function settingsOf(maxConcurrentRuns: number | null) {
  return { maxConcurrentRuns, timezone: 'UTC' } as never;
}

class StubOrgs extends OrgMachineStore {
  list() {
    return [];
  }
  upsert(): void {}
  remove(): void {}
  getActive() {
    return null;
  }
  setActive(): void {}
  get(orgId: string) {
    return { orgId, name: 'Acme', description: '', role: 'relay' as const };
  }
}

class StubIssues {
  issue: IssueRecord | undefined;

  async findById(): Promise<IssueRecord | undefined> {
    return this.issue;
  }
}

class StubBoards {
  board: IssueBoardRecord | undefined;

  async findById(): Promise<IssueBoardRecord | undefined> {
    return this.board;
  }
}

function board(maxConcurrentRuns: number | null, columnLimit: number | null): IssueBoardRecord {
  return {
    id: BOARD,
    orgId: ORG,
    name: 'Delivery',
    description: '',
    color: '#000000',
    icon: 'box',
    status: 'active',
    archivedAt: null,
    createdAt: NOW,
    updatedAt: NOW,
    statuses: [
      {
        key: 'in_progress',
        label: 'In progress',
        category: 'started',
        order: 0,
        isEntry: true,
        maxConcurrentRuns: columnLimit,
      },
    ],
    rules: [],
    maxConcurrentRuns,
  };
}

function issue(): IssueRecord {
  return {
    id: 'issue-1',
    orgId: ORG,
    boardId: BOARD,
    statusKey: 'in_progress',
  } as IssueRecord;
}

function agent(config: Record<string, unknown>): AgentRecord {
  return { id: 'agent-1', name: 'Builder', config } as AgentRecord;
}

function fixture(parts: {
  maxConcurrentRuns?: number | null;
  board?: IssueBoardRecord;
  issue?: IssueRecord | undefined;
}) {
  const admission = new RecordingAdmission();
  const settings = new StubSettings();
  settings.maxConcurrentRuns = parts.maxConcurrentRuns ?? null;
  const issues = new StubIssues();
  issues.issue = 'issue' in parts ? parts.issue : issue();
  const boards = new StubBoards();
  boards.board = parts.board;
  const useCase = new AdmitRunCapacityUseCase(
    settings,
    new StubOrgs(),
    issues as never,
    boards as never,
    admission,
  );
  return { admission, useCase };
}

describe('AdmitRunCapacityUseCase', () => {
  test('card runs carry organization, agent, board and column scopes with owner ids', async () => {
    const parts = fixture({ maxConcurrentRuns: 5, board: board(3, 2) });
    await parts.useCase.execute({
      orgId: ORG,
      runId: 'run-1',
      agent: agent({ [AGENT_MAX_CONCURRENT_RUNS_CONFIG_KEY]: 1 }),
      trigger: { kind: 'issue', id: 'issue-1' },
    });
    const request = parts.admission.requests[0];
    expect(request?.boardId).toBe(BOARD);
    expect(request?.statusKey).toBe('in_progress');
    expect(request?.scopes).toEqual([
      { kind: 'organization', id: ORG, label: 'Acme', limit: 5 },
      { kind: 'agent', id: 'agent-1', label: 'Builder', limit: 1 },
      { kind: 'board', id: BOARD, label: 'Delivery', limit: 3 },
      { kind: 'column', id: `${BOARD}:in_progress`, label: 'In progress', limit: 2 },
    ]);
  });

  test('chat runs carry only organization and agent scopes', async () => {
    const parts = fixture({ board: board(3, 2) });
    await parts.useCase.execute({
      orgId: ORG,
      runId: 'run-chat',
      agent: agent({}),
      trigger: { kind: 'chat', id: 'thread-1' },
    });
    expect(parts.admission.requests[0]?.boardId).toBeNull();
    expect(parts.admission.requests[0]?.statusKey).toBeNull();
    expect(parts.admission.requests[0]?.scopes.map((scope) => scope.kind)).toEqual([
      'organization',
      'agent',
    ]);
  });

  test('no configured limit grants without arithmetic of its own', async () => {
    const parts = fixture({ board: board(null, null) });
    const decision = await parts.useCase.execute({
      orgId: ORG,
      runId: 'run-free',
      agent: agent({}),
      trigger: { kind: 'issue', id: 'issue-1' },
    });
    expect(decision).toEqual({ kind: 'allowed' });
    expect(parts.admission.requests[0]?.scopes.map((scope) => scope.limit)).toEqual([
      null,
      null,
      null,
      null,
    ]);
  });
});
