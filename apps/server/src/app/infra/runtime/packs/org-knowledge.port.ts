import type {
  CapabilityScope,
  KnowledgeHit,
  KnowledgePort,
  KnowledgeReadInput,
  KnowledgeReadResult,
  KnowledgeSearchInput,
} from 'harnesys';
import {
  KnowledgeSourceNotFoundException,
  KnowledgeValidationException,
} from '../../../domain/knowledge/knowledge.error.ts';
import { KnowledgeSearchPort } from '../../../domain/knowledge/knowledge-search.port.ts';
import { KnowledgeStorePort } from '../../../domain/knowledge/knowledge-store.port.ts';
import { SourceRegistryPort } from '../../../domain/source/source-registry.port.ts';

export interface OrgKnowledgeDeps {
  search: KnowledgeSearchPort;
  store: KnowledgeStorePort;
  sources: SourceRegistryPort;
}

export interface OrgKnowledgePortDeps extends OrgKnowledgeDeps {
  orgId: string;
  resolveScope: () => CapabilityScope;
}

export class OrgKnowledgePort implements KnowledgePort {
  constructor(private readonly deps: OrgKnowledgePortDeps) {}

  async indexedSources(sourceIds: readonly string[]): Promise<readonly string[]> {
    const indexed: string[] = [];
    for (const sourceId of sourceIds) {
      if ((await this.deps.store.countChunks(this.deps.orgId, sourceId)) > 0) {
        indexed.push(sourceId);
      }
    }
    return indexed;
  }

  async sourceNames(sourceIds: readonly string[]): Promise<Record<string, string>> {
    const names: Record<string, string> = {};
    for (const sourceId of sourceIds) {
      const record = await this.deps.sources.findById(this.deps.orgId, sourceId);
      if (record) {
        names[sourceId] = record.name;
      }
    }
    return names;
  }

  async search(input: KnowledgeSearchInput): Promise<KnowledgeHit[]> {
    const sourceId = await this.requireSource(input.sourceId);
    return this.deps.search.search(this.deps.orgId, sourceId, input.query, input.limit);
  }

  async read(input: KnowledgeReadInput): Promise<KnowledgeReadResult> {
    const sourceId = await this.requireSource(input.sourceId);
    return await this.deps.store.readChunk(this.deps.orgId, sourceId, input.id);
  }

  private async requireSource(sourceId: string): Promise<string> {
    const resolved = resolveSourceId(sourceId, this.deps.resolveScope());
    if (!(await this.deps.sources.findById(this.deps.orgId, resolved))) {
      throw new KnowledgeSourceNotFoundException(resolved);
    }
    return resolved;
  }
}

function resolveSourceId(sourceId: string, scope: CapabilityScope): string {
  const explicit = sourceId.trim();
  if (explicit !== '') {
    return explicit;
  }
  const fallback = scope.sourceIds[0] ?? '';
  if (fallback === '') {
    throw new KnowledgeValidationException('knowledge-memory: no source in scope');
  }
  return fallback;
}
