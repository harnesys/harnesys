import { AGENT_MAX_CONCURRENT_RUNS_CONFIG_KEY } from '@harnesys/contracts';
import type { AgentRecord } from '../../domain/agent/agent.ts';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import { PendingPlacementPort } from '../../domain/fleet/pending-placement.port.ts';
import type { PendingPlacement } from '../../domain/fleet/pending-placement.ts';
import type { PlacementResult } from '../../domain/fleet/placement.ts';
import {
  RunAdmissionPort,
  type RunAdmissionRequest,
  type RunAdmissionUsage,
} from '../../domain/fleet/run-admission.port.ts';
import { evaluateRunCapacity, type RunCapacityUsage } from '../../domain/fleet/run-capacity.ts';
import type { IssueBoardRecord } from '../../domain/issue/board.ts';
import { IssueBoardRepositoryPort } from '../../domain/issue/board-repository.port.ts';
import type { IssueRecord } from '../../domain/issue/issue.ts';
import { IssueRepositoryPort } from '../../domain/issue/issue-repository.port.ts';
import { OrgMachineStore } from '../../domain/machine/org-machine-store.port.ts';
import { OrgSettingsPort } from '../../domain/skills/org-settings.port.ts';
import { StubMachineConfig } from '../issues/dispatch-issue-execution.fakes.ts';
import { AdmitRunCapacityUseCase } from './admit-run-capacity.use-case.ts';
import { PlacePendingRunUseCase } from './place-pending-run.use-case.ts';

export const ORG = 'org-1';
const NOW = '2026-01-01T00:00:00.000Z';

class SeatAdmission extends RunAdmissionPort {
  private readonly leases = new Map<string, RunAdmissionRequest>();

  async admit(input: RunAdmissionRequest) {
    if (this.leases.has(input.runId)) {
      return { kind: 'allowed' as const };
    }
    const decision = evaluateRunCapacity({ limits: [...input.scopes], usage: this.usageOf(input) });
    if (decision.kind === 'allowed') {
      this.leases.set(input.runId, input);
    }
    return decision;
  }

  async release(): Promise<void> {}

  async usage(): Promise<RunAdmissionUsage> {
    return { organization: 0, boards: new Map(), columns: new Map(), agents: new Map(), queued: 0 };
  }

  async reconcile(): Promise<void> {}

  private usageOf(input: RunAdmissionRequest): RunCapacityUsage {
    const others = [...this.leases.values()].filter((lease) => lease.runId !== input.runId);
    const count = (matches: (lease: RunAdmissionRequest) => boolean) =>
      others.filter(matches).length;
    return {
      organization: { busy: others.length, queued: 0 },
      board: { busy: count((lease) => lease.boardId === input.boardId), queued: 0 },
      column: {
        busy: count(
          (lease) => lease.boardId === input.boardId && lease.statusKey === input.statusKey,
        ),
        queued: 0,
      },
      agent: { busy: count((lease) => lease.agentId === input.agentId), queued: 0 },
    };
  }
}

class MemoryPlacements extends PendingPlacementPort {
  readonly rows = new Map<string, PendingPlacement>();
  private readonly claims = new Map<string, string>();

  async upsert(row: PendingPlacement): Promise<PendingPlacement> {
    this.rows.set(row.runId, row);
    return row;
  }

  async findByRun(_orgId: string, runId: string): Promise<PendingPlacement | null> {
    return this.rows.get(runId) ?? null;
  }

  async listByOrg(): Promise<PendingPlacement[]> {
    return [...this.rows.values()];
  }

  async listByProfile(): Promise<PendingPlacement[]> {
    return [...this.rows.values()];
  }

  async claim(_orgId: string, runId: string, owner: string): Promise<boolean> {
    if (this.claims.has(runId)) {
      return false;
    }
    this.claims.set(runId, owner);
    return true;
  }

  async release(_orgId: string, runId: string, owner: string): Promise<void> {
    if (this.claims.get(runId) === owner) {
      this.claims.delete(runId);
    }
  }

  async removeClaimed(_orgId: string, runId: string, owner: string): Promise<boolean> {
    if (this.claims.get(runId) !== owner) {
      return false;
    }
    this.claims.delete(runId);
    this.rows.delete(runId);
    return true;
  }

  async remove(_orgId: string, runId: string): Promise<void> {
    this.rows.delete(runId);
  }

  async updateReason(_orgId: string, runId: string, input: { lastReason: string }): Promise<void> {
    const row = this.rows.get(runId);
    if (row === undefined) {
      return;
    }
    this.rows.set(runId, { ...row, lastReason: input.lastReason });
  }

  ownerOf(runId: string): string | undefined {
    return this.claims.get(runId);
  }
}

class RecordingExecutor {
  readonly retried: string[] = [];
  readonly written = new Map<string, number>();

  async lifecycle() {
    return {
      get: async (runId: string) => ({ runId, threadId: `thread-${runId}`, status: 'waiting' }),
    };
  }

  async events() {
    return {
      appendForThread: async (threadId: string) => {
        this.written.set(threadId, (this.written.get(threadId) ?? 0) + 1);
        return [];
      },
    };
  }

  async retry(_orgId: string, runId: string): Promise<{ runId: string }> {
    this.retried.push(runId);
    return { runId };
  }
}

export function pendingRow(runId: string): PendingPlacement {
  return {
    runId,
    orgId: ORG,
    threadId: `thread-${runId}`,
    profileId: 'local',
    configRevision: 1,
    createdAt: NOW,
    lastReason: 'waiting',
    attempt: 0,
    priority: 3,
    trigger: { kind: 'issue', id: 'issue-1' },
    expiresAt: null,
    payload: { agentId: 'agent-1', text: 'go' },
    lastCandidatesJson: '[]',
  };
}

export function selected(runId: string): Extract<PlacementResult, { kind: 'selected' }> {
  return {
    kind: 'selected',
    nodeId: 'host-1',
    request: { runId, profileId: 'local', profileSource: 'organization', requiredSources: [] },
    candidates: [{ nodeId: 'host-1', eligible: true, reasons: [], activeClaims: 0 }],
  };
}

class StubAgents extends AgentRegistryPort {
  async list(): Promise<AgentRecord[]> {
    return [agent()];
  }

  async findById(): Promise<AgentRecord | undefined> {
    return agent();
  }

  findByName(): Promise<undefined> {
    return Promise.resolve(undefined);
  }

  insert(): Promise<never> {
    return Promise.reject(new Error('not used'));
  }

  update(): Promise<never> {
    return Promise.reject(new Error('not used'));
  }

  delete(): Promise<void> {
    return Promise.resolve();
  }
}

function agent(): AgentRecord {
  return {
    id: 'agent-1',
    orgId: ORG,
    name: 'Builder',
    role: 'dev',
    instructions: '',
    budgetUsdDaily: null,
    level: 'top',
    parentId: null,
    departmentId: null,
    ownerActorId: null,
    executionProfileId: null,
    status: 'active',
    sharedSourceIds: [],
    sourceLevels: {},
    secretNames: [],
    skills: [],
    mcpServers: [],
    enabledPlugins: {},
    defaultModeId: null,
    config: { [AGENT_MAX_CONCURRENT_RUNS_CONFIG_KEY]: 1 },
    hooks: [],
    createdAt: NOW,
    updatedAt: NOW,
  };
}

const NOT_USED = () => Promise.reject(new Error('not used'));

class StubSettings extends OrgSettingsPort {
  constructor(private readonly orgLimit: number | null) {
    super();
  }

  get() {
    return { maxConcurrentRuns: this.orgLimit } as never;
  }

  async load() {
    return { maxConcurrentRuns: this.orgLimit } as never;
  }

  async set() {
    return { maxConcurrentRuns: this.orgLimit } as never;
  }

  evict(): void {}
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

class StubCapacityIssues extends IssueRepositoryPort {
  findById(): Promise<IssueRecord> {
    return Promise.resolve({
      id: 'issue-1',
      orgId: ORG,
      boardId: 'board-1',
      statusKey: 'todo',
    } as IssueRecord);
  }
  listByOrg = NOT_USED;
  listByBoardWindow = NOT_USED;
  findByBoardAndClientKey = NOT_USED;
  listChildren = NOT_USED;
  insert = NOT_USED;
  update = NOT_USED;
  delete = NOT_USED;
  clearLabelFromAll = NOT_USED;
}

class StubCapacityBoards extends IssueBoardRepositoryPort {
  findById(): Promise<IssueBoardRecord> {
    return Promise.resolve({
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
      statuses: [{ key: 'todo', label: 'Todo', category: 'started', order: 0, isEntry: true }],
      rules: [],
      maxConcurrentRuns: null,
    } as IssueBoardRecord);
  }
  listByOrg = NOT_USED;
  insert = NOT_USED;
  update = NOT_USED;
  delete = NOT_USED;
  addStatus = NOT_USED;
  updateStatus = NOT_USED;
  removeStatus = NOT_USED;
  reorderStatuses = NOT_USED;
  saveRule = NOT_USED;
  removeRule = NOT_USED;
  reorderRules = NOT_USED;
}

export function fixture(orgLimit: number | null) {
  const placements = new MemoryPlacements();
  const executor = new RecordingExecutor();
  const admit = new AdmitRunCapacityUseCase(
    new StubSettings(orgLimit),
    new StubOrgs(),
    new StubCapacityIssues(),
    new StubCapacityBoards(),
    new SeatAdmission(),
  );
  const useCase = new PlacePendingRunUseCase(
    executor as never,
    {} as never,
    new StubAgents(),
    {} as never,
    {} as never,
    {} as never,
    { emit: () => {} } as never,
    placements,
    admit,
    {} as never,
    {} as never,
    new StubMachineConfig(),
    {} as never,
  );
  return { placements, executor, useCase };
}
