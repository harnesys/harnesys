import { Injectable } from '@harnesys/brix';
import type {
  KnowledgeSearchError,
  KnowledgeSearchHit,
  KnowledgeSearchResponse,
} from '@harnesys/studio-shared';
import { KnowledgeSearchPort } from '../../domain/knowledge/knowledge-search.port.ts';
import { normalizeKnowledgeSearchDir } from '../../domain/knowledge/knowledge-search-scope.ts';
import type { SourceRecord } from '../../domain/source/source-registry.port.ts';
import { SourceRegistryPort } from '../../domain/source/source-registry.port.ts';
import { filterSourcesByVisibility } from '../../domain/source/ui-visibility.policy.ts';

const DEFAULT_SEARCH_LIMIT = 50;

export interface SearchOrgKnowledgeRequest {
  orgId: string;
  surfaceHostId: string | null;
  query: string;
  sourceId?: string;
  dir?: string;
  limit?: number;
}

@Injectable()
export class SearchOrgKnowledgeUseCase {
  constructor(
    private readonly search: KnowledgeSearchPort,
    private readonly sources: SourceRegistryPort,
  ) {}

  async execute(request: SearchOrgKnowledgeRequest): Promise<KnowledgeSearchResponse> {
    const limit = request.limit ?? DEFAULT_SEARCH_LIMIT;
    const dir = normalizeKnowledgeSearchDir(request.dir);
    const targets = await this.resolveTargets(request);
    const hits: KnowledgeSearchHit[] = [];
    const errors: KnowledgeSearchError[] = [];
    let remaining = limit;
    let truncated = false;
    for (const source of targets) {
      if (remaining <= 0) {
        truncated = true;
        break;
      }
      const requested = remaining;
      try {
        const found = await this.search.search({
          orgId: request.orgId,
          sourceId: source.id,
          query: request.query,
          limit: requested,
          ...(dir === undefined ? {} : { dir }),
        });
        for (const hit of found) {
          hits.push({ ...hit, sourceId: source.id, sourceName: source.name });
        }
        remaining -= found.length;
        if (found.length >= requested) {
          truncated = true;
        }
      } catch (error) {
        errors.push({
          sourceId: source.id,
          sourceName: source.name,
          message: error instanceof Error ? error.message : 'search failed',
        });
      }
    }
    return { hits, truncated, errors };
  }

  private async resolveTargets(request: SearchOrgKnowledgeRequest): Promise<SourceRecord[]> {
    const visible = filterSourcesByVisibility(
      await this.sources.list(request.orgId),
      request.surfaceHostId,
    );
    if (request.sourceId === undefined) {
      return visible;
    }
    return visible.filter((source) => source.id === request.sourceId);
  }
}
