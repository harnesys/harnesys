import { Injectable } from '@harnesys/brix';
import type {
  KnowledgeFileRecord,
  KnowledgeFileStatus,
  KnowledgeFilesByStatus,
  KnowledgeIndexState,
  KnowledgeRootRecord,
  KnowledgeSettings,
  KnowledgeStats,
  UpsertKnowledgeSettingsRequest,
} from '@harnesys/studio-shared';
import type { KnowledgeHit, KnowledgeReadResult } from 'harnesys';
import { StudioEmbeddings } from '../../domain/knowledge/embeddings.ts';
import { FilesWatcherPort } from '../../domain/knowledge/files-watcher.port.ts';
import { KnowledgeIndexEventsPort } from '../../domain/knowledge/knowledge-index-events.port.ts';
import { KnowledgeIndexerPort } from '../../domain/knowledge/knowledge-indexer.port.ts';
import { KnowledgeSearchPort } from '../../domain/knowledge/knowledge-search.port.ts';
import {
  KnowledgeStorePort,
  type UpsertKnowledgeRootInput,
} from '../../domain/knowledge/knowledge-store.port.ts';
import { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import { MachineConfigPort } from '../../domain/machine/machine-config.port.ts';
import { LlmModelPort, LlmProviderPort } from '../../domain/provider/llm-provider.port.ts';
import { resolveProviderApiKey } from '../../domain/secret/provider-api-key.ts';
import { SecretStorePort } from '../../domain/secret/secret-store.port.ts';
import { SourceMaterializationPort } from '../../domain/source/source-materialization.port.ts';
import { trace } from '../../libs/trace.ts';
import { resolveContentRoot as resolveExistingContentRoot } from '../content/content-root.ts';
import { registerOrgTeardownHook } from '../org-sqlite/org-sqlite-session.ts';
import { knowledgeQueryVectorOf } from '../persistence/knowledge/knowledge-search.ts';
import { PersistenceProvider } from '../persistence/persistence-provider.ts';
import { materializedRootOf } from '../source/source-location.adapter.ts';
import { modelRefFromSettings } from './knowledge-embeddings.ts';
import { KnowledgeIndexRepo } from './knowledge-index-repo.ts';
import { KnowledgeIndexer } from './knowledge-indexer.ts';
import { KnowledgeSourceWatch } from './knowledge-source-watch.ts';

interface OrgRuntime {
  indexRepo: KnowledgeIndexRepo;
  indexer: KnowledgeIndexer;
  embeddings: StudioEmbeddings;
  refCount: number;
}

@Injectable()
export class KnowledgeAdapter
  extends KnowledgeStorePort
  implements KnowledgeIndexerPort, KnowledgeSearchPort
{
  private readonly runtimes = new Map<string, OrgRuntime>();
  private readonly opening = new Map<string, Promise<OrgRuntime>>();
  private readonly sourceWatch: KnowledgeSourceWatch;

  constructor(
    private readonly layout: HostFsLayoutPort,
    private readonly machine: MachineConfigPort,
    private readonly providers: LlmProviderPort,
    private readonly models: LlmModelPort,
    private readonly secrets: SecretStorePort,
    private readonly events: KnowledgeIndexEventsPort,
    filesWatcher: FilesWatcherPort,
    private readonly persistence: PersistenceProvider,
    private readonly materializations: SourceMaterializationPort,
  ) {
    super();
    this.sourceWatch = new KnowledgeSourceWatch(filesWatcher);
    registerOrgTeardownHook(this.layout, {
      drain: (orgId) => this.stopOrgWork(orgId),
      evict: (orgId) => {
        this.runtimes.delete(orgId);
      },
    });
  }

  private async stopOrgWork(orgId: string): Promise<void> {
    this.sourceWatch.stopOrg(orgId);
    const runtime = this.runtimes.get(orgId);
    if (runtime === undefined) {
      return;
    }
    for (const state of await runtime.indexer.listStates()) {
      await runtime.indexer.cancel(state.sourceId);
    }
  }

  private embeddingsDeps(orgId: string, modelRef?: { provider: string; model: string }) {
    return {
      providers: this.providers,
      models: this.models,
      orgId,
      modelRef,
      resolveApiKey: (provider: { id: string; apiKey: string | null }) =>
        resolveProviderApiKey(this.secrets, orgId, provider.id, provider.apiKey),
    };
  }
  private async repoOf(orgId: string): Promise<KnowledgeIndexRepo> {
    return new KnowledgeIndexRepo(await this.persistence.openOrg(orgId));
  }
  async listRoots(orgId: string, sourceId: string): Promise<KnowledgeRootRecord[]> {
    const repo = await this.repoOf(orgId);
    return repo.listRoots(sourceId);
  }

  async upsertRoot(input: UpsertKnowledgeRootInput): Promise<KnowledgeRootRecord> {
    const repo = await this.repoOf(input.orgId);
    return repo.upsertRoot(input);
  }

  async deleteRoot(orgId: string, sourceId: string, path: string): Promise<void> {
    const repo = await this.repoOf(orgId);
    await repo.deleteRoot(sourceId, path);
  }

  async countChunks(orgId: string, sourceId: string): Promise<number> {
    const repo = await this.repoOf(orgId);
    return repo.countChunks(sourceId);
  }

  async countFilesByStatus(orgId: string, sourceId: string): Promise<KnowledgeFilesByStatus> {
    const repo = await this.repoOf(orgId);
    return repo.countFilesByStatus(sourceId);
  }

  async getSettings(orgId: string, sourceId: string): Promise<KnowledgeSettings> {
    const repo = await this.repoOf(orgId);
    return repo.getSettingsOrDefault(sourceId);
  }

  async putSettings(
    orgId: string,
    sourceId: string,
    patch: UpsertKnowledgeSettingsRequest,
  ): Promise<KnowledgeSettings> {
    const repo = await this.repoOf(orgId);
    const settings = await repo.putSettings(sourceId, patch);
    await this.syncSourceWatch(orgId, sourceId, settings.watchEnabled);
    return settings;
  }

  async listFiles(
    orgId: string,
    sourceId: string,
    status?: KnowledgeFileStatus,
  ): Promise<KnowledgeFileRecord[]> {
    const repo = await this.repoOf(orgId);
    return repo.listFiles(sourceId, status);
  }

  async getIndexState(orgId: string, sourceId: string): Promise<KnowledgeIndexState> {
    const runtime = this.runtimes.get(orgId);
    if (runtime) {
      return runtime.indexer.getState(sourceId);
    }
    const repo = await this.repoOf(orgId);
    return repo.getState(sourceId);
  }

  async getStats(orgId: string, sourceId: string): Promise<KnowledgeStats> {
    const [chunkCount, filesByStatus] = await Promise.all([
      this.countChunks(orgId, sourceId),
      this.countFilesByStatus(orgId, sourceId),
    ]);
    return { chunkCount, filesByStatus };
  }

  async readChunk(orgId: string, sourceId: string, id: string): Promise<KnowledgeReadResult> {
    const repo = await this.repoOf(orgId);
    return repo.readChunk(sourceId, id);
  }

  async deleteForSource(orgId: string, sourceId: string): Promise<void> {
    this.sourceWatch.stopSource(orgId, sourceId);
    const repo = await this.repoOf(orgId);
    await repo.deleteForSource(sourceId);
  }

  async startFullReindex(orgId: string, sourceId: string): Promise<KnowledgeIndexState> {
    const runtime = await this.acquire(orgId);
    try {
      await runtime.indexer.startFullReindex(sourceId);
      return await runtime.indexer.getState(sourceId);
    } finally {
      this.release(orgId);
    }
  }

  async cancel(orgId: string, sourceId: string): Promise<KnowledgeIndexState> {
    const runtime = await this.acquire(orgId);
    try {
      await runtime.indexer.cancel(sourceId);
      return await runtime.indexer.getState(sourceId);
    } finally {
      this.release(orgId);
    }
  }

  getState(orgId: string, sourceId: string): Promise<KnowledgeIndexState> {
    return this.getIndexState(orgId, sourceId);
  }

  async listIndexStates(orgId: string): Promise<KnowledgeIndexState[]> {
    const runtime = this.runtimes.get(orgId);
    if (runtime) {
      return runtime.indexer.listStates();
    }
    const repo = await this.repoOf(orgId);
    return repo.listStates();
  }

  async onFileEvent(orgId: string, sourceId: string, uri: string, removed: boolean): Promise<void> {
    const runtime = await this.acquire(orgId);
    try {
      if (removed) {
        await runtime.indexRepo.deleteFileAndChunks(sourceId, uri);
        return;
      }
      await runtime.indexer.enqueuePaths(sourceId, [uri]);
    } finally {
      this.release(orgId);
    }
  }

  private async syncSourceWatch(
    orgId: string,
    sourceId: string,
    watchEnabled: boolean,
  ): Promise<void> {
    const contentRoot = await this.resolveContentRoot(orgId, sourceId);
    this.sourceWatch.sync({
      orgId,
      sourceId,
      contentRoot,
      watchEnabled,
      onEvent: (eventOrgId, eventSourceId, uri, removed) => {
        void this.onFileEvent(eventOrgId, eventSourceId, uri, removed).catch((error: unknown) => {
          trace('knowledge', 'file event failed', {
            orgId: eventOrgId,
            sourceId: eventSourceId,
            uri,
            removed,
            error: error instanceof Error ? error.message : String(error),
          });
        });
      },
    });
  }

  private async resolveContentRoot(orgId: string, sourceId: string): Promise<string | undefined> {
    const hostId = this.machine.get().id;
    try {
      const materialization = await this.materializations.find(orgId, sourceId, hostId);
      if (!materialization) {
        return undefined;
      }
      const root = materializedRootOf(
        {
          state: materialization.state,
          localPath: materialization.localPath,
          origin: materialization.origin,
        },
        this.layout.orgSourceDir(orgId, sourceId),
      );
      return root === null ? undefined : resolveExistingContentRoot(root);
    } catch (err) {
      trace('knowledge', 'content root unresolved', {
        orgId,
        sourceId,
        error: err instanceof Error ? err.message : String(err),
      });
      return undefined;
    }
  }

  async search(orgId: string, sourceId: string, query: string, limit = 5): Promise<KnowledgeHit[]> {
    const repo = await this.repoOf(orgId);
    const settings = await repo.getSettingsOrDefault(sourceId);
    if (settings.backend !== 'vector') {
      return repo.searchFts(sourceId, query, limit);
    }
    const embeddings = new StudioEmbeddings(
      this.embeddingsDeps(orgId, modelRefFromSettings(settings)),
    );
    const queryVector = await knowledgeQueryVectorOf(embeddings, query);
    if (queryVector === undefined) {
      return [];
    }
    return repo.searchVector(sourceId, limit, queryVector);
  }
  private async acquire(orgId: string): Promise<OrgRuntime> {
    const existing = this.runtimes.get(orgId);
    if (existing) {
      existing.refCount += 1;
      return existing;
    }
    const opening = this.opening.get(orgId);
    if (opening) {
      const runtime = await opening;
      runtime.refCount += 1;
      return runtime;
    }
    const pending = this.openRuntime(orgId);
    this.opening.set(orgId, pending);
    try {
      const runtime = await pending;
      runtime.refCount += 1;
      return runtime;
    } finally {
      this.opening.delete(orgId);
    }
  }

  private async openRuntime(orgId: string): Promise<OrgRuntime> {
    const repo = await this.repoOf(orgId);
    const embeddings = new StudioEmbeddings(this.embeddingsDeps(orgId));
    const embeddingsDeps = this.embeddingsDeps(orgId);
    const indexer = new KnowledgeIndexer(repo, {
      resolveProjectPath: (sourceId) => this.resolveContentRoot(orgId, sourceId),
      listEnabledRoots: async (sourceId) => {
        const settings = await repo.getSettingsOrDefault(sourceId);
        if (settings.entireSource) {
          return ['.'];
        }
        return (await repo.listRoots(sourceId))
          .filter((root) => root.enabled)
          .map((root) => root.path);
      },
      embeddings,
      embeddingsDeps,
      events: this.events,
    });
    const runtime: OrgRuntime = {
      indexRepo: repo,
      indexer,
      embeddings,
      refCount: 0,
    };
    this.runtimes.set(orgId, runtime);
    return runtime;
  }

  private release(orgId: string): void {
    const runtime = this.runtimes.get(orgId);
    if (!runtime) {
      return;
    }
    runtime.refCount -= 1;
  }
}
