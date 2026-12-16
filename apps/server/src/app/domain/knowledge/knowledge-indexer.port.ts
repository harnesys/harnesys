import type { KnowledgeIndexState, KnowledgeSourceIndexConfig } from '@harnesys/studio-shared';

export abstract class KnowledgeIndexerPort {
  abstract startFullReindex(orgId: string, sourceId: string): Promise<KnowledgeIndexState>;
  abstract cancel(orgId: string, sourceId: string): Promise<KnowledgeIndexState>;
  abstract getState(orgId: string, sourceId: string): Promise<KnowledgeIndexState>;
  abstract listIndexStates(orgId: string): Promise<KnowledgeIndexState[]>;
  abstract listSourceIndexConfigs(orgId: string): Promise<KnowledgeSourceIndexConfig[]>;
  abstract onFileEvent(
    orgId: string,
    sourceId: string,
    uri: string,
    removed: boolean,
  ): Promise<void>;
}
