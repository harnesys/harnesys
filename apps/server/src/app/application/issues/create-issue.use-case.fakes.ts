import { type OrgSettings, OrgSettingsSchema } from '@harnesys/contracts';
import type { AgentRecord } from '../../domain/agent/agent.ts';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import { ExecutionProfilePort } from '../../domain/execution-profile/execution-profile.port.ts';
import type { IssueBoardRecord } from '../../domain/issue/board.ts';
import { IssueBoardRepositoryPort } from '../../domain/issue/board-repository.port.ts';
import { IssueClientKeyDuplicateException } from '../../domain/issue/issue.error.ts';
import {
  type IssueBoardWindowPage,
  type IssueBoardWindowQuery,
  type IssueInsert,
  type IssuePatch,
  type IssueRecord,
  issueBoardWindowPage,
} from '../../domain/issue/issue.ts';
import { IssueDependencyRepositoryPort } from '../../domain/issue/issue-dependency-repository.port.ts';
import { IssueRepositoryPort } from '../../domain/issue/issue-repository.port.ts';
import type { IssueLabelRecord } from '../../domain/issue/label.ts';
import { IssueLabelRepositoryPort } from '../../domain/issue/label-repository.port.ts';
import { OrgSettingsPort } from '../../domain/skills/org-settings.port.ts';
import { type SourceRecord, SourceRegistryPort } from '../../domain/source/source-registry.port.ts';

export class MemoryIssues extends IssueRepositoryPort {
  readonly rows = new Map<string, IssueRecord>();

  async listByOrg(orgId: string): Promise<IssueRecord[]> {
    return [...this.rows.values()].filter((row) => row.orgId === orgId);
  }

  async listByBoardWindow(
    orgId: string,
    input: IssueBoardWindowQuery,
  ): Promise<IssueBoardWindowPage> {
    return issueBoardWindowPage([...this.rows.values()], orgId, input);
  }

  async findById(orgId: string, id: string): Promise<IssueRecord | undefined> {
    const row = this.rows.get(id);
    return row && row.orgId === orgId ? { ...row } : undefined;
  }

  async findByBoardAndClientKey(
    orgId: string,
    boardId: string,
    clientKey: string,
  ): Promise<IssueRecord | undefined> {
    return (
      [...this.rows.values()].find(
        (row) => row.orgId === orgId && row.boardId === boardId && row.clientKey === clientKey,
      ) ?? undefined
    );
  }

  listChildren(): never {
    throw new Error('not used');
  }

  async insert(rec: IssueInsert): Promise<IssueRecord> {
    if (rec.clientKey !== undefined && rec.clientKey !== null) {
      const duplicate = [...this.rows.values()].find(
        (row) =>
          row.orgId === rec.orgId && row.boardId === rec.boardId && row.clientKey === rec.clientKey,
      );
      if (duplicate) {
        throw new IssueClientKeyDuplicateException(rec.boardId, rec.clientKey);
      }
    }
    const row: IssueRecord = {
      ...rec,
      assigneeAgentId: null,
      assigneeActorId: null,
      assignee: null,
      assignedByActorId: null,
      assignedBy: null,
      assignedAt: null,
      createdByActorId: rec.createdByActorId,
      createdBy: null,
      blockedReason: rec.blockedReason ?? null,
      retryAt: rec.retryAt ?? null,
      statusEnteredAt: rec.createdAt,
      clientKey: rec.clientKey ?? null,
    };
    this.rows.set(row.id, row);
    return { ...row };
  }

  async update(orgId: string, id: string, patch: IssuePatch): Promise<IssueRecord> {
    const row = this.rows.get(id);
    if (!row || row.orgId !== orgId) {
      throw new Error(`issue not found: ${id}`);
    }
    const next = { ...row, ...patch };
    this.rows.set(id, next);
    return { ...next };
  }

  async delete(): Promise<void> {}

  async clearLabelFromAll(): Promise<void> {}
}

export class MemoryBoards extends IssueBoardRepositoryPort {
  constructor(private readonly board: IssueBoardRecord) {
    super();
  }

  listByOrg(): never {
    throw new Error('not used');
  }

  async findById(orgId: string, id: string): Promise<IssueBoardRecord | undefined> {
    return this.board.orgId === orgId && this.board.id === id ? this.board : undefined;
  }

  insert(): never {
    throw new Error('not used');
  }

  update(): never {
    throw new Error('not used');
  }

  async delete(): Promise<void> {}

  addStatus(): never {
    throw new Error('not used');
  }

  updateStatus(): never {
    throw new Error('not used');
  }

  async removeStatus(): Promise<void> {}

  async reorderStatuses(): Promise<void> {}

  saveRule(): never {
    throw new Error('not used');
  }

  async removeRule(): Promise<void> {}

  async reorderRules(): Promise<void> {}
}

export class MemoryDependencies extends IssueDependencyRepositoryPort {
  async listByIssue(): Promise<[]> {
    return [];
  }

  async listDependents(): Promise<[]> {
    return [];
  }

  async listAll(): Promise<[]> {
    return [];
  }

  insert(): never {
    throw new Error('not used');
  }

  async delete(): Promise<void> {}
}

export class MemoryAgents extends AgentRegistryPort {
  constructor(private readonly agent: AgentRecord) {
    super();
  }

  async list(): Promise<AgentRecord[]> {
    return [this.agent];
  }

  async findById(_orgId: string, id: string): Promise<AgentRecord | undefined> {
    return this.agent.id === id ? this.agent : undefined;
  }

  async findByName(): Promise<undefined> {
    return undefined;
  }

  async insert(): Promise<never> {
    throw new Error('not used');
  }

  async update(): Promise<never> {
    throw new Error('not used');
  }

  async delete(): Promise<void> {}
}

export class MemoryLabels extends IssueLabelRepositoryPort {
  constructor(private readonly labels: IssueLabelRecord[] = []) {
    super();
  }

  async listByOrg(orgId: string): Promise<IssueLabelRecord[]> {
    return this.labels.filter((label) => label.orgId === orgId);
  }

  async findById(orgId: string, id: string): Promise<IssueLabelRecord | undefined> {
    return this.labels.find((label) => label.orgId === orgId && label.id === id);
  }

  insert(): never {
    throw new Error('not used');
  }

  update(): never {
    throw new Error('not used');
  }

  async delete(): Promise<void> {}
}

export class MemorySources extends SourceRegistryPort {
  constructor(private readonly source: SourceRecord | null) {
    super();
  }

  async list(): Promise<never> {
    throw new Error('not used');
  }

  async findById(): Promise<SourceRecord | null> {
    return this.source;
  }

  async findBySourceId(sourceId: string): Promise<SourceRecord | null> {
    return this.source?.id === sourceId ? this.source : null;
  }

  async findDefaultSource(): Promise<null> {
    return null;
  }

  async setDefaultSource(): Promise<void> {}

  async insert(): Promise<void> {}

  async updateVisibility(): Promise<void> {}

  async updateName(): Promise<void> {}

  async updateDistribution(): Promise<void> {}

  async updateVcs(): Promise<void> {}

  async updateAvailability(): Promise<void> {}

  async updateLspJson(): Promise<void> {}

  async updateFingerprint(): Promise<void> {}

  async remove(): Promise<void> {}
}

export class StubProfiles extends ExecutionProfilePort {
  async list(): Promise<[]> {
    return [];
  }

  async findById(): Promise<undefined> {
    return undefined;
  }

  async findByName(): Promise<undefined> {
    return undefined;
  }

  async insert(): Promise<never> {
    throw new Error('not used');
  }

  async update(): Promise<never> {
    throw new Error('not used');
  }

  async setNodes(): Promise<never> {
    throw new Error('not used');
  }

  async removeNodeFromAll(): Promise<void> {}

  async getDefault(): Promise<undefined> {
    return undefined;
  }

  async setDefault(): Promise<void> {}

  async getDefaultHostSandboxMode(): Promise<'off'> {
    return 'off';
  }

  async setDefaultHostSandboxMode(): Promise<void> {}

  async delete(): Promise<void> {}

  async ensureLocalDefault(): Promise<never> {
    throw new Error('not used');
  }

  async countUsage(): Promise<never> {
    throw new Error('not used');
  }
}

export class StubOrgSettings extends OrgSettingsPort {
  constructor(private readonly timeZone = 'UTC') {
    super();
  }

  override get(): OrgSettings {
    return OrgSettingsSchema.parse({ timezone: this.timeZone });
  }

  override load(): Promise<OrgSettings> {
    return Promise.resolve(this.get());
  }

  override async set(): Promise<never> {
    throw new Error('not used');
  }

  override evict(): void {}
}
