import { Database } from 'bun:sqlite';
import type {
  KnowledgeIndexState,
  KnowledgeSettings,
  UpsertKnowledgeSettingsRequest,
} from '@harnesys/studio-shared';
import { drizzle } from 'drizzle-orm/bun-sqlite';
import type { AgentPatch, AgentRecord } from '../../../domain/agent/agent.ts';
import { AgentRegistryPort } from '../../../domain/agent/agent-registry.port.ts';
import { KnowledgeSearchPort } from '../../../domain/knowledge/knowledge-search.port.ts';
import {
  KnowledgeStorePort,
  type UpsertKnowledgeRootInput,
} from '../../../domain/knowledge/knowledge-store.port.ts';
import type {
  LlmModel,
  LlmModelInsert,
  LlmModelPatch,
  LlmProvider,
  LlmProviderInsert,
  LlmProviderPatch,
} from '../../../domain/provider/llm-provider.port.ts';
import { LlmModelPort, LlmProviderPort } from '../../../domain/provider/llm-provider.port.ts';
import { SourceRegistryPort } from '../../../domain/source/source-registry.port.ts';
import type { ThreadActiveRun, ThreadPatch, ThreadRecord } from '../../../domain/thread/thread.ts';
import { ThreadRepositoryPort } from '../../../domain/thread/thread-repository.port.ts';
import { CREATE_ORG_MEMORY_SETTINGS_SQL } from '../../org-sqlite/org-sql.ts';
import type { OrgSqliteDb } from '../../org-sqlite/org-sqlite-session.ts';
import * as schema from '../../org-sqlite/schema/index.ts';

export class MemoryAgents extends AgentRegistryPort {
  rows: AgentRecord[] = [];
  async list(orgId: string): Promise<AgentRecord[]> {
    return this.rows.filter((row) => row.orgId === orgId);
  }
  async findById(orgId: string, id: string): Promise<AgentRecord | undefined> {
    return this.rows.find((row) => row.orgId === orgId && row.id === id);
  }
  async findByName(orgId: string, name: string): Promise<AgentRecord | undefined> {
    return this.rows.find((row) => row.orgId === orgId && row.name === name);
  }
  async insert(rec: AgentRecord): Promise<AgentRecord> {
    this.rows.push(rec);
    return rec;
  }
  async update(orgId: string, id: string, patch: AgentPatch): Promise<AgentRecord> {
    const current = await this.findById(orgId, id);
    if (!current) {
      throw new Error(`missing agent ${id}`);
    }
    return { ...current, ...patch };
  }
  async delete(orgId: string, id: string): Promise<void> {
    this.rows = this.rows.filter((row) => !(row.orgId === orgId && row.id === id));
  }
}

export class MemoryProviders extends LlmProviderPort {
  rows: LlmProvider[] = [];
  async list(orgId: string): Promise<LlmProvider[]> {
    return this.rows.filter((row) => row.orgId === orgId);
  }
  async findById(orgId: string, id: string): Promise<LlmProvider | undefined> {
    return this.rows.find((row) => row.orgId === orgId && row.id === id);
  }
  async findByName(orgId: string, name: string): Promise<LlmProvider | undefined> {
    return this.rows.find((row) => row.orgId === orgId && row.name === name);
  }
  async insert(rec: LlmProviderInsert): Promise<LlmProvider> {
    this.rows.push(rec);
    return rec;
  }
  async update(orgId: string, id: string, patch: LlmProviderPatch): Promise<LlmProvider> {
    const current = await this.findById(orgId, id);
    if (!current) {
      throw new Error(`missing provider ${id}`);
    }
    return { ...current, ...patch };
  }
  async delete(orgId: string, id: string): Promise<void> {
    this.rows = this.rows.filter((row) => !(row.orgId === orgId && row.id === id));
  }
}

export class MemoryModels extends LlmModelPort {
  rows: LlmModel[] = [];
  async listByProvider(_orgId: string, providerId: string): Promise<LlmModel[]> {
    return this.rows.filter((row) => row.providerId === providerId);
  }
  async findById(_orgId: string, id: string): Promise<LlmModel | undefined> {
    return this.rows.find((row) => row.id === id);
  }
  async findByProviderAndName(
    _orgId: string,
    providerId: string,
    name: string,
  ): Promise<LlmModel | undefined> {
    return this.rows.find((row) => row.providerId === providerId && row.name === name);
  }
  async insert(_orgId: string, rec: LlmModelInsert): Promise<LlmModel> {
    this.rows.push(rec);
    return rec;
  }
  async update(_orgId: string, id: string, patch: LlmModelPatch): Promise<LlmModel> {
    const current = await this.findById(_orgId, id);
    if (!current) {
      throw new Error(`missing model ${id}`);
    }
    return { ...current, ...patch };
  }
  async delete(_orgId: string, id: string): Promise<void> {
    this.rows = this.rows.filter((row) => row.id !== id);
  }
}

export class MemoryThreads extends ThreadRepositoryPort {
  rows: ThreadRecord[] = [];
  async listByOrg(orgId: string): Promise<ThreadRecord[]> {
    return this.rows.filter((row) => row.orgId === orgId);
  }
  async findById(orgId: string, id: string): Promise<ThreadRecord | undefined> {
    return this.rows.find((row) => row.orgId === orgId && row.id === id);
  }
  async listActiveRuns(): Promise<ThreadActiveRun[]> {
    return [];
  }
  async findActiveRun(): Promise<ThreadActiveRun | undefined> {
    return undefined;
  }

  async findByIssueAndAgent(
    _orgId: string,
    _issueId: string,
    _agentId: string,
  ): Promise<ThreadRecord | undefined> {
    return undefined;
  }

  async threadIdsWithRuns(): Promise<Set<string>> {
    return new Set();
  }

  async threadHasRuns(_orgId: string, threadId: string): Promise<boolean> {
    return (await this.threadIdsWithRuns()).has(threadId);
  }
  async listByIssue(orgId: string, issueId: string): Promise<ThreadRecord[]> {
    return this.rows.filter((row) => row.orgId === orgId && row.issueId === issueId);
  }
  async insert(rec: ThreadRecord): Promise<ThreadRecord> {
    this.rows.push(rec);
    return rec;
  }
  async markRead(orgId: string, id: string, at: string): Promise<ThreadRecord> {
    const row = await this.findById(orgId, id);
    if (!row) {
      throw new Error('thread not found');
    }
    return { ...row, lastReadAt: at > row.updatedAt ? at : row.updatedAt };
  }

  async patch(orgId: string, id: string, patch: ThreadPatch): Promise<ThreadRecord> {
    const current = await this.findById(orgId, id);
    if (!current) {
      throw new Error(`missing thread ${id}`);
    }
    return { ...current, ...patch };
  }
  async updateTitle(orgId: string, id: string, title: string): Promise<ThreadRecord> {
    return this.patch(orgId, id, { title });
  }
  async touch(): Promise<void> {}
  async delete(orgId: string, id: string): Promise<void> {
    this.rows = this.rows.filter((row) => !(row.orgId === orgId && row.id === id));
  }
  async deleteByAgent(): Promise<void> {}
}

export class FakeSources extends SourceRegistryPort {
  async list(): Promise<never[]> {
    return [];
  }
  async findById(): Promise<null> {
    return null;
  }
  async findBySourceId(): Promise<null> {
    return null;
  }
  async findManagedWorkspace(): Promise<null> {
    return null;
  }
  async insert(): Promise<void> {}
  async updateVisibility(): Promise<void> {}
  async updateName(): Promise<void> {}
  async updateDistribution(): Promise<void> {}
  async updateVcs(): Promise<void> {}
  async updateAvailability(): Promise<void> {}
  async updateLspJson(): Promise<void> {}
  async remove(): Promise<void> {}
}

export class FakeKnowledgeSearch extends KnowledgeSearchPort {
  search(): Promise<never[]> {
    return Promise.resolve([]);
  }
}

export class FakeKnowledgeStore extends KnowledgeStorePort {
  listRoots(): Promise<never[]> {
    return Promise.resolve([]);
  }
  upsertRoot(input: UpsertKnowledgeRootInput) {
    return Promise.resolve({
      sourceId: input.sourceId,
      path: input.path,
      enabled: input.enabled ?? true,
    });
  }
  async deleteRoot(): Promise<void> {}
  countChunks(): Promise<number> {
    return Promise.resolve(0);
  }
  countFilesByStatus() {
    return Promise.resolve({ pending: 0, indexed: 0, skipped: 0, error: 0 });
  }
  getSettings(_orgId: string, sourceId: string): Promise<KnowledgeSettings> {
    return Promise.resolve({
      sourceId,
      entireSource: false,
      backend: 'fts',
      embedProvider: null,
      embedModel: null,
      watchEnabled: false,
      updatedAt: '2026-01-01T00:00:00.000Z',
    });
  }
  async putSettings(
    orgId: string,
    sourceId: string,
    patch: UpsertKnowledgeSettingsRequest,
  ): Promise<KnowledgeSettings> {
    return { ...(await this.getSettings(orgId, sourceId)), ...patch };
  }
  listFiles(): Promise<never[]> {
    return Promise.resolve([]);
  }
  getIndexState(_orgId: string, sourceId: string): Promise<KnowledgeIndexState> {
    return Promise.resolve({
      sourceId,
      status: 'idle',
      phase: null,
      processed: 0,
      total: 0,
      lastError: null,
      startedAt: null,
      finishedAt: null,
    });
  }
  getStats() {
    return Promise.resolve({
      chunkCount: 0,
      filesByStatus: { pending: 0, indexed: 0, skipped: 0, error: 0 },
    });
  }
  readChunk() {
    return Promise.resolve({ id: 'chunk-1', text: '' });
  }
  async deleteForSource(): Promise<void> {}
}

export function memoryDb(): OrgSqliteDb {
  const sqlite = new Database(':memory:');
  sqlite.exec(CREATE_ORG_MEMORY_SETTINGS_SQL);
  return drizzle(sqlite, { schema });
}

export { MemoryThreadAgents } from './thread-agent.fakes.ts';
