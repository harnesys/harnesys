import { describe, expect, test } from 'bun:test';
import type {
  KnowledgeFileRecord,
  KnowledgeFilesByStatus,
  KnowledgeIndexState,
  KnowledgeRootRecord,
  KnowledgeSettings,
  KnowledgeStats,
  UpsertKnowledgeSettingsRequest,
} from '@harnesys/studio-shared';
import type {
  AgentSourcePathPort,
  CapabilityScope,
  KnowledgeHit,
  KnowledgeReadResult,
} from 'harnesys';
import { KnowledgeSourceNotFoundException } from '../../../domain/knowledge/knowledge.error.ts';
import {
  KnowledgeSearchPort,
  type KnowledgeSearchRequest,
} from '../../../domain/knowledge/knowledge-search.port.ts';
import {
  KnowledgeStorePort,
  type UpsertKnowledgeRootInput,
} from '../../../domain/knowledge/knowledge-store.port.ts';
import { SourcePathNotFoundException } from '../../../domain/source/source-path.error.ts';
import type { SourceRecord } from '../../../domain/source/source-registry.port.ts';
import { SourceRegistryPort } from '../../../domain/source/source-registry.port.ts';
import { OrgKnowledgePort } from './org-knowledge.port.ts';

const SCOPE: CapabilityScope = {
  orgId: 'org-1',
  agentId: 'agent-1',
  hostId: 'host-1',
  threadId: 'thread-0',
  sourceIds: ['src-1'],
};

const EMPTY_SCOPE: CapabilityScope = { ...SCOPE, sourceIds: [] };

const EMPTY_FILES_BY_STATUS: KnowledgeFilesByStatus = {
  pending: 0,
  indexed: 0,
  skipped: 0,
  error: 0,
};

interface MemoryChunk extends KnowledgeReadResult {
  sourceId: string;
}

function source(id: string, orgId: string): SourceRecord {
  return {
    id,
    orgId,
    name: id,
    description: null,
    distribution: { kind: 'host-bound', hostId: '00000000-0000-4000-8000-000000000001' },
    uiVisibility: 'host',
    isDefault: true,
    vcs: null,
    availability: { hostIds: [] },
    lspJson: null,
    fingerprintJson: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
}

class MemoryKnowledgeSearch extends KnowledgeSearchPort {
  calls: Array<{ orgId: string; sourceId: string; query: string; limit?: number }> = [];
  hits: KnowledgeHit[] = [{ id: 'chunk-1', text: 'hello world' }];

  search(request: KnowledgeSearchRequest): Promise<KnowledgeHit[]> {
    this.calls.push({
      orgId: request.orgId,
      sourceId: request.sourceId,
      query: request.query,
      ...(request.limit === undefined ? {} : { limit: request.limit }),
    });
    return Promise.resolve(this.hits);
  }
}

class MemoryKnowledgeStore extends KnowledgeStorePort {
  chunks: MemoryChunk[] = [
    { id: 'chunk-1', sourceId: 'src-1', text: 'hello world', uri: 'docs/hello.md' },
  ];

  listRoots(): Promise<KnowledgeRootRecord[]> {
    return Promise.resolve([]);
  }

  upsertRoot(input: UpsertKnowledgeRootInput): Promise<KnowledgeRootRecord> {
    return Promise.resolve({
      sourceId: input.sourceId,
      path: input.path,
      enabled: input.enabled ?? true,
    });
  }

  async deleteRoot(): Promise<void> {}

  countChunks(): Promise<number> {
    return Promise.resolve(1);
  }

  countFilesByStatus(): Promise<KnowledgeFilesByStatus> {
    return Promise.resolve({ ...EMPTY_FILES_BY_STATUS });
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

  listFiles(): Promise<KnowledgeFileRecord[]> {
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

  getStats(): Promise<KnowledgeStats> {
    return Promise.resolve({ chunkCount: 0, filesByStatus: { ...EMPTY_FILES_BY_STATUS } });
  }

  async readChunk(_orgId: string, sourceId: string, id: string): Promise<KnowledgeReadResult> {
    const row = this.chunks.find((chunk) => chunk.id === id && chunk.sourceId === sourceId);
    if (!row) {
      throw new KnowledgeSourceNotFoundException('knowledge chunk not found');
    }
    const { sourceId: _sourceId, ...result } = row;
    return result;
  }

  async deleteForSource(): Promise<void> {}
}

class MemorySources extends SourceRegistryPort {
  constructor(private readonly items: SourceRecord[]) {
    super();
  }

  async list(orgId: string): Promise<SourceRecord[]> {
    return this.items.filter((item) => item.orgId === orgId);
  }

  async findById(orgId: string, sourceId: string): Promise<SourceRecord | null> {
    return this.items.find((item) => item.orgId === orgId && item.id === sourceId) ?? null;
  }

  async findBySourceId(sourceId: string): Promise<SourceRecord | null> {
    return this.items.find((item) => item.id === sourceId) ?? null;
  }

  async findDefaultSource(): Promise<SourceRecord | null> {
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

function pathsFake(): AgentSourcePathPort {
  return {
    resolvePath: async (input) => {
      if (input.path !== '/srv/repo') {
        throw new SourcePathNotFoundException(input.path, ['Repo (/srv/repo)']);
      }
      return {
        kind: 'source',
        sourceId: 'src-1',
        sourceName: 'Repo',
        sourcePath: '/srv/repo',
        worktree: null,
      };
    },
    sourceView: async (input) =>
      input.sourceId === 'src-1'
        ? { name: 'Repo', path: '/srv/repo', pathUnavailable: null }
        : null,
  };
}

function setup(scope: CapabilityScope = SCOPE) {
  const search = new MemoryKnowledgeSearch();
  const store = new MemoryKnowledgeStore();
  const sources = new MemorySources([source('src-1', 'org-1')]);
  const port = new OrgKnowledgePort({
    orgId: 'org-1',
    search,
    store,
    sources,
    resolveScope: () => scope,
    paths: pathsFake(),
  });
  return { search, store, port };
}

describe('OrgKnowledgePort', () => {
  test('corpus reports the run-host path and index state', async () => {
    const { port } = setup();
    await expect(port.corpus()).resolves.toEqual([
      { name: 'Repo', path: '/srv/repo', pathUnavailable: null, indexed: true },
    ]);
  });

  test('search resolves the absolute source path to the internal source', async () => {
    const { search, port } = setup();
    const hits = await port.search({ sourcePath: '/srv/repo', query: 'hello' });
    expect(hits).toEqual([{ id: 'chunk-1', text: 'hello world' }]);
    expect(search.calls).toEqual([{ orgId: 'org-1', sourceId: 'src-1', query: 'hello' }]);
  });

  test('search falls back to the first indexed shared source', async () => {
    const { search, port } = setup();
    await port.search({ query: 'hello' });
    expect(search.calls).toEqual([{ orgId: 'org-1', sourceId: 'src-1', query: 'hello' }]);
  });

  test('empty scope explains how to share a source', async () => {
    const { port } = setup(EMPTY_SCOPE);
    await expect(Promise.resolve().then(() => port.search({ query: 'hello' }))).rejects.toThrow(
      'no knowledge source is shared with this run',
    );
  });

  test('a path outside the shared sources names the path, never an id', async () => {
    const { search, port } = setup();
    const failure = port.search({ sourcePath: '/srv/private', query: 'hello' });
    await expect(failure).rejects.toThrow('/srv/private');
    expect(search.calls).toEqual([]);
  });

  test('read returns the seeded chunk text', async () => {
    const { port } = setup();
    await expect(port.read({ sourcePath: '/srv/repo', id: 'chunk-1' })).resolves.toEqual({
      id: 'chunk-1',
      text: 'hello world',
      uri: 'docs/hello.md',
    });
  });

  test('read rejects unknown chunk with the store not-found error', async () => {
    const { port } = setup();
    await expect(
      Promise.resolve().then(() => port.read({ sourcePath: '/srv/repo', id: 'missing' })),
    ).rejects.toThrow('knowledge chunk not found');
  });
});
