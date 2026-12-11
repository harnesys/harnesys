export abstract class SourceWatchGatePort {
  abstract acquire(orgId: string): () => void;
  abstract stopSource(orgId: string, sourceId: string): Promise<void>;
}
