import { Injectable } from '@harnesys/brix';
import type { KnowledgeIndexState } from '@harnesys/studio-shared';
import { HostConnectionRepositoryPort } from '../../domain/host/host-connection-repository.port.ts';
import { KnowledgeSourceNotFoundException } from '../../domain/knowledge/knowledge.error.ts';
import { KnowledgeIndexerPort } from '../../domain/knowledge/knowledge-indexer.port.ts';
import { MachineConfigPort } from '../../domain/machine/machine-config.port.ts';
import { SourceCapabilityUnavailableException } from '../../domain/source/source.error.ts';
import {
  sourceCapabilities,
  sourceCapabilityRemedy,
} from '../../domain/source/source-capabilities.ts';
import { SourceRegistryPort } from '../../domain/source/source-registry.port.ts';

export interface ReindexKnowledgeRequest {
  orgId: string;
  sourceId: string;
}

@Injectable()
export class ReindexKnowledgeUseCase {
  constructor(
    private readonly indexer: KnowledgeIndexerPort,
    private readonly sources: SourceRegistryPort,
    private readonly machine: MachineConfigPort,
    private readonly connections: HostConnectionRepositoryPort,
  ) {}

  async execute(request: ReindexKnowledgeRequest): Promise<KnowledgeIndexState> {
    const source = await this.sources.findById(request.orgId, request.sourceId);
    if (!source) {
      return Promise.reject(new KnowledgeSourceNotFoundException(request.sourceId));
    }
    const capabilities = sourceCapabilities(source.distribution, {
      localHostId: this.machine.get().id,
      vcs: source.vcs,
    });
    if (!capabilities.knowledge) {
      const name =
        source.distribution.kind === 'ssh'
          ? ((await this.connections.findById(request.orgId, source.distribution.connectionId))
              ?.name ?? null)
          : null;
      return Promise.reject(
        new SourceCapabilityUnavailableException(
          request.sourceId,
          'knowledge',
          sourceCapabilityRemedy(source.distribution, 'knowledge', name),
        ),
      );
    }
    return this.indexer.startFullReindex(request.orgId, request.sourceId);
  }
}
