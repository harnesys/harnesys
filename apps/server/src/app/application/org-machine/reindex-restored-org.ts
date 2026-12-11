import type { Logger } from '@harnesys/brix';
import { KnowledgeIndexerPort } from '../../domain/knowledge/knowledge-indexer.port.ts';
import { KnowledgeStorePort } from '../../domain/knowledge/knowledge-store.port.ts';
import { MachineConfigPort } from '../../domain/machine/machine-config.port.ts';
import { DeploymentStoragePort } from '../../domain/persistence/deployment-storage.port.ts';
import { sourceCapabilities } from '../../domain/source/source-capabilities.ts';
import { SourceMaterializationPort } from '../../domain/source/source-materialization.port.ts';
import { SourceRegistryPort } from '../../domain/source/source-registry.port.ts';

export interface ReindexRestoredOrgDeps {
  readonly sources: SourceRegistryPort;
  readonly materializations: SourceMaterializationPort;
  readonly knowledge: KnowledgeStorePort;
  readonly indexer: KnowledgeIndexerPort;
  readonly storage: DeploymentStoragePort;
  readonly machineConfig: MachineConfigPort;
  readonly logger: Logger;
}

export async function reindexVectorSourcesAfterRestore(
  orgId: string,
  deps: ReindexRestoredOrgDeps,
): Promise<void> {
  try {
    if (deps.storage.mode() !== 'postgres') {
      return;
    }
    const sources = await deps.sources.list(orgId);
    const hostId = deps.machineConfig.get().id;
    for (const source of sources) {
      if (
        !sourceCapabilities(source.distribution, { localHostId: hostId, vcs: source.vcs }).knowledge
      ) {
        continue;
      }
      const materialization = await deps.materializations.find(orgId, source.id, hostId);
      if (materialization === null || materialization.state !== 'ready') {
        continue;
      }
      await reindexSource(orgId, source.id, deps);
    }
  } catch (error) {
    warnReindexFailure(orgId, undefined, error, deps.logger);
  }
}

async function reindexSource(
  orgId: string,
  sourceId: string,
  deps: ReindexRestoredOrgDeps,
): Promise<void> {
  try {
    if ((await deps.knowledge.getStats(orgId, sourceId)).chunkCount === 0) {
      return;
    }
    const settings = await deps.knowledge.getSettings(orgId, sourceId);
    if (settings.backend !== 'vector') {
      return;
    }
    await deps.indexer.startFullReindex(orgId, sourceId);
  } catch (error) {
    warnReindexFailure(orgId, sourceId, error, deps.logger);
  }
}

function warnReindexFailure(
  orgId: string,
  sourceId: string | undefined,
  error: unknown,
  logger: Logger,
): void {
  logger.warn(
    { orgId, sourceId, error: error instanceof Error ? error.message : String(error) },
    'knowledge reindex after restore failed',
  );
}
