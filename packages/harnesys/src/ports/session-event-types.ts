export const CONTEXT_EVENT_KINDS = [
  'working_directory',
  'mode_directive',
  'recommended_skills',
  'deferred_tools',
  'team',
  'memory_semantic',
  'memory_pin',
  'message_feedback',
  'capabilities',
  'channel',
  'hooks',
  'budget_policy',
] as const;

export type ContextEventKind = (typeof CONTEXT_EVENT_KINDS)[number];

export function isContextEventKind(value: unknown): value is ContextEventKind {
  return typeof value === 'string' && (CONTEXT_EVENT_KINDS as readonly string[]).includes(value);
}

export type SessionEventType =
  | 'user'
  | 'text-delta'
  | 'reasoning-delta'
  | 'reasoning-start'
  | 'reasoning-end'
  | 'tool'
  | 'source'
  | 'file'
  | 'ask'
  | 'hitl.answer'
  | 'run.started'
  | 'model.usage'
  | 'model.stats'
  | 'model.retry'
  | 'model.throttle'
  | 'compaction'
  | 'compaction.progress'
  | 'context'
  | 'run.completed'
  | 'run.cancelled'
  | 'run.failed'
  | 'run.resumed'
  | 'run.notice'
  | 'done'
  | 'guard'
  | 'error'
  | 'agent.handoff'
  | 'agent.spawned'
  | 'agent.completed'
  | 'agent.failed'
  | 'map.started'
  | 'map.item.started'
  | 'map.item.completed'
  | 'map.item.failed'
  | 'map.completed'
  | 'wait.started'
  | 'wait.resumed'
  | 'placement.decided'
  | 'graph.trace'
  | 'hook'
  | 'memory';

export interface ContextSessionEvent {
  type: 'context';
  kind: ContextEventKind;
  text: string;
  hash: string;
  supersedes?: boolean;
  seq?: number;
  runId?: string;
}

export interface SessionEventScope {
  threadSeq?: number;
  at?: number;
  conversational?: boolean;
  author?: { provider: string; providerUserId: string; displayName: string; actorId?: string };
  mentionedActorIds?: string[];
  agentId?: string;
  agentName?: string;
  engSeq?: number;
}
