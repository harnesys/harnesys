import type {
  AgentSourcePathPort,
  AgentSourceView,
  CapabilityScope,
  KnowledgeHit,
  KnowledgePort,
  KnowledgeReadInput,
  KnowledgeReadResult,
  KnowledgeSearchInput,
  KnowledgeSourceRef,
} from 'harnesys';
import { agentSourceErrorMessage } from 'harnesys/packs';
import { KnowledgeValidationException } from '../../../domain/knowledge/knowledge.error.ts';
import { KnowledgeSearchPort } from '../../../domain/knowledge/knowledge-search.port.ts';
import { KnowledgeStorePort } from '../../../domain/knowledge/knowledge-store.port.ts';
import { RunHostUnknownException } from '../../../domain/source/source-path.error.ts';
import { SourceRegistryPort } from '../../../domain/source/source-registry.port.ts';

export interface OrgKnowledgeDeps {
  search: KnowledgeSearchPort;
  store: KnowledgeStorePort;
  sources: SourceRegistryPort;
}

export interface OrgKnowledgePortDeps extends OrgKnowledgeDeps {
  orgId: string;
  resolveScope: () => CapabilityScope;
  paths?: AgentSourcePathPort;
}

interface ResolvedKnowledgeSource {
  sourceId: string;
  ref: KnowledgeSourceRef;
}

const NOT_CONFIGURED =
  'no knowledge source is shared with this run. Steps for the user: open the Sources page → add the documents (repository or folder) → share the source with this agent (agent settings → Sources) → in Sources → the source → enable indexing (pick paths or "index entire source") → run reindex. knowledge_search answers once the first chunk is indexed; relay these steps instead of retrying.';

function refLabel(ref: KnowledgeSourceRef): string {
  if (ref.path !== null) {
    return `"${ref.name}" (${ref.path})`;
  }
  return `"${ref.name}" (no local path on this host)`;
}

export class OrgKnowledgePort implements KnowledgePort {
  constructor(private readonly deps: OrgKnowledgePortDeps) {}

  async corpus(): Promise<KnowledgeSourceRef[]> {
    const scope = this.deps.resolveScope();
    const hostId = requireRunHost(scope);
    const refs: KnowledgeSourceRef[] = [];
    for (const sourceId of scope.sourceIds) {
      const view = await this.sourceView(sourceId, hostId);
      if (view === null) {
        continue;
      }
      refs.push({
        name: view.name,
        path: view.path,
        pathUnavailable: view.pathUnavailable,
        indexed: (await this.deps.store.countChunks(this.deps.orgId, sourceId)) > 0,
      });
    }
    return refs;
  }

  async search(input: KnowledgeSearchInput): Promise<KnowledgeHit[]> {
    const picked = await this.pickSource(input.sourcePath);
    return this.deps.search.search({
      orgId: this.deps.orgId,
      sourceId: picked.sourceId,
      query: input.query,
      ...(input.limit === undefined ? {} : { limit: input.limit }),
    });
  }

  async read(input: KnowledgeReadInput): Promise<KnowledgeReadResult> {
    const picked = await this.pickSource(input.sourcePath);
    return await this.deps.store.readChunk(this.deps.orgId, picked.sourceId, input.id);
  }

  private async pickSource(sourcePath: string | undefined): Promise<ResolvedKnowledgeSource> {
    const scope = this.deps.resolveScope();
    const hostId = requireRunHost(scope);
    if (scope.sourceIds.length === 0) {
      throw new KnowledgeValidationException(NOT_CONFIGURED);
    }
    if (sourcePath !== undefined && sourcePath.trim() !== '') {
      const resolved = await this.resolvePath(sourcePath, hostId);
      if (!scope.sourceIds.includes(resolved.sourceId)) {
        throw new KnowledgeValidationException(
          `source path ${sourcePath} is not among the knowledge sources shared with this run (${await this.corpusLabels(hostId)}). Ask the user to share it: Sources page → the source → share to this agent, then index it.`,
        );
      }
      return this.requireIndexed(resolved);
    }
    for (const sourceId of scope.sourceIds) {
      const view = await this.sourceView(sourceId, hostId);
      if (view === null || view.path === null) {
        continue;
      }
      const indexed = await this.deps.store.countChunks(this.deps.orgId, sourceId);
      if (indexed > 0) {
        return {
          sourceId,
          ref: { ...view, indexed: true },
        };
      }
    }
    throw new KnowledgeValidationException(
      `none of the knowledge sources shared with this run (${await this.corpusLabels(hostId)}) has an indexed corpus yet, so a search cannot match anything. Ask the user: Sources page → pick a source → add paths to the knowledge index (or "index entire source") → start reindex; then search again.`,
    );
  }

  private async requireIndexed(
    resolved: ResolvedKnowledgeSource,
  ): Promise<ResolvedKnowledgeSource> {
    if (resolved.ref.indexed) {
      return resolved;
    }
    const label = refLabel(resolved.ref);
    throw new KnowledgeValidationException(
      `source ${label} is shared with this run but nothing is indexed in it yet, so a search cannot match anything. Ask the user: Sources page → the source → add paths to the knowledge index (or switch it to "index entire source") → start reindex; then search again.`,
    );
  }

  private async resolvePath(sourcePath: string, hostId: string): Promise<ResolvedKnowledgeSource> {
    if (this.deps.paths === undefined) {
      throw new KnowledgeValidationException(
        'source paths cannot be resolved in this runtime; report it to the user instead of retrying',
      );
    }
    try {
      const resolved = await this.deps.paths.resolvePath({
        orgId: this.deps.orgId,
        hostId,
        path: sourcePath,
        allow: 'source',
      });
      const indexed = (await this.deps.store.countChunks(this.deps.orgId, resolved.sourceId)) > 0;
      return {
        sourceId: resolved.sourceId,
        ref: {
          name: resolved.sourceName,
          path: resolved.sourcePath,
          pathUnavailable: null,
          indexed,
        },
      };
    } catch (err) {
      throw new KnowledgeValidationException(agentSourceErrorMessage(err, { path: sourcePath }));
    }
  }

  private async sourceView(sourceId: string, hostId: string): Promise<KnowledgeSourceRef | null> {
    if (this.deps.paths === undefined) {
      throw new KnowledgeValidationException(
        'source paths cannot be resolved in this runtime; report it to the user instead of retrying',
      );
    }
    let view: AgentSourceView | null;
    try {
      view = await this.deps.paths.sourceView({
        orgId: this.deps.orgId,
        hostId,
        sourceId,
      });
    } catch (err) {
      throw new KnowledgeValidationException(agentSourceErrorMessage(err));
    }
    if (view === null) {
      const record = await this.deps.sources.findById(this.deps.orgId, sourceId);
      if (record === null) {
        return null;
      }
      return { name: record.name, path: null, pathUnavailable: 'not-materialized', indexed: false };
    }
    return {
      name: view.name,
      path: view.path,
      pathUnavailable: view.pathUnavailable,
      indexed: false,
    };
  }

  private async corpusLabels(hostId: string): Promise<string> {
    const scope = this.deps.resolveScope();
    const labels: string[] = [];
    for (const sourceId of scope.sourceIds) {
      const view = await this.sourceView(sourceId, hostId);
      if (view !== null) {
        labels.push(refLabel({ ...view, indexed: false }));
      }
    }
    return labels.length === 0 ? 'none' : labels.join(', ');
  }
}

function requireRunHost(scope: CapabilityScope): string {
  const hostId = scope.hostId?.trim();
  if (!hostId) {
    throw new RunHostUnknownException();
  }
  return hostId;
}
