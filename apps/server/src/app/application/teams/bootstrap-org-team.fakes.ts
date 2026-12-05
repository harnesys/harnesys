import type { TeamBootstrapResult } from '@harnesys/contracts';
import type { PackRegistration } from 'harnesys';
import {
  definePack,
  registerPack,
  type TeamBootstrapRunClaim,
  TeamBootstrapRunPort,
} from 'harnesys';
import { PackRegistryPort } from '../../domain/capabilities/pack-registry.port.ts';
import {
  type EscalationPolicyCreateInput,
  EscalationPolicyRepositoryPort,
  type EscalationPolicyUpdateInput,
} from '../../domain/escalation/escalation.port.ts';
import type { EscalationPolicyRecord } from '../../domain/escalation/escalation.ts';
import type { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import { type HostConfig, MachineConfigPort } from '../../domain/machine/machine-config.port.ts';
import { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import type { SourceRegistryPort } from '../../domain/source/source-registry.port.ts';
import { TeamValidationException } from '../../domain/teams/team.error.ts';
import type { LocalExecutorPort } from '../../domain/thread/local-executor.port.ts';
import type { MemoryActorStore } from '../actors/actor-directory.fixture.ts';
import type {
  FakeDepartments,
  FakeMemberships,
} from '../departments/department-membership.fixture.ts';
import { ORG_ID, SOURCE } from './bootstrap-org-team.fixtures.ts';
import type { FakeAgents } from './create-team-from-preset.use-case.fakes.ts';
import type { FakeBoards } from './create-team-from-preset.use-case.work-fakes.ts';

export class FakePolicies extends EscalationPolicyRepositoryPort {
  rows: EscalationPolicyRecord[] = [];

  async list(orgId: string): Promise<EscalationPolicyRecord[]> {
    return this.rows.filter((row) => row.orgId === orgId);
  }

  async findById(orgId: string, policyId: string): Promise<EscalationPolicyRecord | null> {
    return this.rows.find((row) => row.orgId === orgId && row.id === policyId) ?? null;
  }

  async create(input: EscalationPolicyCreateInput): Promise<EscalationPolicyRecord> {
    const policyId = crypto.randomUUID();
    const record: EscalationPolicyRecord = {
      id: policyId,
      orgId: input.orgId,
      departmentId: input.departmentId,
      name: input.name,
      event: input.event,
      enabled: input.enabled,
      effectiveFrom: input.effectiveFrom,
      createdAt: input.now,
      updatedAt: input.now,
      steps: input.steps.map((step, position) => ({
        id: crypto.randomUUID(),
        orgId: input.orgId,
        policyId,
        position,
        afterMinutes: step.afterMinutes,
        target: step.target,
        action: step.action,
      })),
    };
    this.rows.push(record);
    return record;
  }

  async update(_input: EscalationPolicyUpdateInput): Promise<EscalationPolicyRecord> {
    throw new Error('not implemented');
  }

  async delete(orgId: string, policyId: string): Promise<void> {
    this.rows = this.rows.filter((row) => row.orgId !== orgId || row.id !== policyId);
  }

  async claimSeed(): Promise<boolean> {
    return false;
  }
}

export class FakeRuns extends TeamBootstrapRunPort {
  readonly rows = new Map<
    string,
    { status: 'pending' | 'completed'; result?: TeamBootstrapResult }
  >();

  async claim(orgId: string, idempotencyKey: string): Promise<TeamBootstrapRunClaim> {
    const id = `${orgId}:${idempotencyKey}`;
    const existing = this.rows.get(id);
    if (existing?.status === 'completed' && existing.result !== undefined) {
      return { status: 'stored', result: existing.result };
    }
    if (existing !== undefined) {
      throw new TeamValidationException('still in progress');
    }
    this.rows.set(id, { status: 'pending' });
    return { status: 'claimed' };
  }

  async complete(
    orgId: string,
    idempotencyKey: string,
    result: TeamBootstrapResult,
  ): Promise<void> {
    this.rows.set(`${orgId}:${idempotencyKey}`, { status: 'completed', result });
  }
}

export class SnapshotTransactions extends OrgTransactionPort {
  capture: () => () => void = () => () => {};

  async runInTransaction<T>(_orgId: string, work: () => T | Promise<T>): Promise<T> {
    const restore = this.capture();
    try {
      return await work();
    } catch (error) {
      restore();
      throw error;
    }
  }

  afterCommit(_orgId: string, work: () => void | Promise<void>): void {
    void work();
  }
}

export interface FakeStores {
  agents: FakeAgents;
  departments: FakeDepartments;
  memberships: FakeMemberships;
  boards: FakeBoards;
  policies: FakePolicies;
  runs: FakeRuns;
  actors: MemoryActorStore;
}

export function snapshotState(state: FakeStores): () => void {
  const copy = structuredClone({
    agents: state.agents.items,
    departments: state.departments.rows,
    memberships: state.memberships.rows,
    boards: state.boards.items,
    rules: state.boards.rules,
    policies: state.policies.rows,
    runs: state.runs.rows,
    actors: state.actors.rows,
  });
  return () => {
    replaceMap(state.agents.items, copy.agents);
    state.departments.rows = copy.departments;
    state.memberships.rows = copy.memberships;
    replaceMap(state.boards.items, copy.boards);
    replaceMap(state.boards.rules, copy.rules);
    state.policies.rows = copy.policies;
    replaceMap(state.runs.rows, copy.runs);
    replaceMap(state.actors.rows, copy.actors);
  };
}

function replaceMap<K, V>(target: Map<K, V>, source: Map<K, V>): void {
  target.clear();
  for (const [key, value] of source) {
    target.set(key, value);
  }
}

export function stubSources(): SourceRegistryPort {
  const port: Pick<SourceRegistryPort, 'findById'> = {
    findById: async (orgId, sourceId) =>
      orgId === ORG_ID && sourceId === SOURCE.id ? SOURCE : null,
  };
  return port as SourceRegistryPort;
}

export function stubLocalExecutor(): LocalExecutorPort {
  const port: Pick<LocalExecutorPort, 'listMcpServers'> = {
    listMcpServers: async () => [],
  };
  return port as LocalExecutorPort;
}

export function stubLayout(): HostFsLayoutPort {
  const port: Pick<HostFsLayoutPort, 'orgDataDir' | 'orgDir'> = {
    orgDataDir: (orgId) => `/data/orgs/${orgId}`,
    orgDir: (orgId) => `/orgs/${orgId}`,
  };
  return port as HostFsLayoutPort;
}

class StubMachineConfig extends MachineConfigPort {
  get(): HostConfig {
    return { id: 'host-1', name: 'host', listen: '127.0.0.1:0', token: 'token' };
  }
  set(_host: HostConfig): void {}
}

export function stubMachineConfig(): MachineConfigPort {
  return new StubMachineConfig();
}

function filesRegistration(): PackRegistration {
  return registerPack(
    definePack({
      name: 'files',
      version: '1.0.0',
      description: 'files pack stub',
      meta: {
        tools: [
          { name: 'read_file', description: 'read a file' },
          { name: 'write_file', description: 'write a file' },
        ],
        skills: [],
        hasSettings: false,
      },
      create: () => ({}),
    }),
  );
}

class FakePackRegistry extends PackRegistryPort {
  private readonly items: PackRegistration[] = [filesRegistration()];

  register(): void {
    throw new Error('not used');
  }

  unregister(): void {
    throw new Error('not used');
  }

  registrations(): PackRegistration[] {
    return this.items;
  }

  find(name: string): PackRegistration | undefined {
    return this.items.find((registration) => registration.pack.name === name);
  }

  revision(): number {
    return this.items.length;
  }
}

export function stubPackRegistry(): PackRegistryPort {
  return new FakePackRegistry();
}
