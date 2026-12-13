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
  | 'run.completed'
  | 'run.cancelled'
  | 'run.failed'
  | 'run.resumed'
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
  | 'hook'
  | 'memory';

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
