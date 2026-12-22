export interface MemorySessionEvent {
  type: 'memory';
  subtype: 'memory.consolidated' | 'memory.superseded' | 'memory.reflected';
  added?: number;
  updated?: number;
  superseded?: number;
  skipped?: number;
  facts?: Array<{ factId: string; action: 'added' | 'updated'; text: string }>;
  factId?: string;
  supersededById?: string;
  seq?: number;
  runId?: string;
}
