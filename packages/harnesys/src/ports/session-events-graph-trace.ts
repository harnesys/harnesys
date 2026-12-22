export interface GraphTraceSessionEvent {
  type: 'graph.trace';
  phase: 'node.started' | 'node.completed' | 'edge';
  nodeId?: string;
  nodeType?: string;
  fromNodeId?: string;
  toNodeId?: string;
  when?: string;
  jump?: boolean;
  route?: string | null;
  confidence?: number;
  fallback?: boolean;
  model?: string;
  status?: 'ok' | 'waiting' | 'error' | 'skipped';
  durationMs?: number;
  error?: string;
  seq?: number;
  runId?: string;
}
