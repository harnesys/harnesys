import type { EmbeddingsPort, StudioEmbeddingsDeps } from '../../domain/knowledge/embeddings.ts';
import { KnowledgeIndexEventsPort } from '../../domain/knowledge/knowledge-index-events.port.ts';
import type { KnowledgeIndexRepo } from './knowledge-index-repo.ts';
import type {
  KnowledgeIndexStatePatch,
  KnowledgeIndexStateRecord,
  KnowledgeSettingsRecord,
} from './knowledge-index-types.ts';

export interface KnowledgeIndexerOptions {
  resolveProjectPath: (sourceId: string) => Promise<string | undefined>;
  listEnabledRoots: (sourceId: string) => Promise<string[]>;
  embeddings?: EmbeddingsPort;
  embeddingsDeps?: StudioEmbeddingsDeps;
  events?: KnowledgeIndexEventsPort;
}
export interface ProjectJob {
  cancel: boolean;
  chain: Promise<void>;
  pendingUris: string[];
  busy: boolean;
  currentUri: string | null;
  controller?: AbortController;
}
export interface KnowledgeIndexerHost {
  repo: KnowledgeIndexRepo;
  options: KnowledgeIndexerOptions;
  resolveEmbeddings(
    sourceId: string,
    settings: KnowledgeSettingsRecord,
  ): EmbeddingsPort | undefined;
  ensureJob(sourceId: string): ProjectJob;
  upsertState(
    sourceId: string,
    patch: KnowledgeIndexStatePatch,
  ): Promise<KnowledgeIndexStateRecord>;
  emitState(sourceId: string): Promise<void>;
  bumpProcessed(sourceId: string): Promise<void>;
}
export function isAbortError(err: unknown): boolean {
  return (
    (err instanceof DOMException && err.name === 'AbortError') ||
    (err instanceof Error && err.name === 'AbortError')
  );
}
