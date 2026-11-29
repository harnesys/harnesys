export interface MemoryFactsChangedEvent {
  agentName: string;
  phase: 'progress' | 'done';
  done?: number;
  total?: number;
  failed?: number;
}

export type MemoryFactsChangedListener = (
  frame: MemoryFactsChangedEvent & { orgId: string },
) => void;

export abstract class MemoryEventsPort {
  abstract publish(orgId: string, event: MemoryFactsChangedEvent): void;
  abstract subscribe(listener: MemoryFactsChangedListener): () => void;
}
