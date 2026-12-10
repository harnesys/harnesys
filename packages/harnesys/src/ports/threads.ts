import type { UpdateThreadMetaBody, UpdateThreadPolicyBody } from '@harnesys/contracts';
import type { ManagerThreadTailItem } from '../domain/manager.ts';
import type { CapabilityScope } from '../domain/pack.ts';

export interface ThreadMemberSummary {
  actorId: string;
  kind: 'user' | 'agent';
  displayName: string;
  handle: string | null;
  agentId: string | null;
  role: 'owner' | 'member';
}

export interface ThreadSummary {
  id: string;
  title: string;
  kind: string;
  agentId: string | null;
  agentName: string | null;
  members: ThreadMemberSummary[];
}

export interface ThreadHistoryQuery {
  threadId?: string;
  beforeSeq?: number;
  limit?: number;
}

export type ThreadSearchScope = 'thread' | 'org';

export interface ThreadHistoryMessage {
  threadId: string;
  threadSeq: number;
  role: 'user' | 'assistant';
  author?: string;
  text: string;
}

export interface ThreadHistoryPage {
  messages: ThreadHistoryMessage[];
  hasMore: boolean;
  oldestSeq: number | null;
}

export interface ThreadSearchQuery {
  query: string;
  scope?: ThreadSearchScope;
  threadId?: string;
  limit?: number;
}

export interface ThreadSearchResult {
  hits: ThreadHistoryMessage[];
  hasMore: boolean;
}

export interface ThreadTailQuery {
  threadId?: string;
  limit: number;
}

export interface ThreadQueueQuery {
  threadId?: string;
  limit: number;
}

export type ThreadWakeResult =
  | { status: 'delivered'; runId: string }
  | { status: 'queued'; reason: 'active_run' | 'pending_ask' }
  | { status: 'coalesced' };

export interface ThreadWakeInput {
  text: string;
  dedupKey?: string;
}

export interface ThreadQueueItem {
  itemId: string;
  text: string;
  origin: string | null;
  targetRunId: string | null;
  clientEventId: string | null;
  queuedAt: string;
}

export interface ThreadCreateInput {
  title?: string;
  kind?: 'chat' | 'group';
  agentIds?: string[];
  issueId?: string;
  icon?: string;
  color?: string;
}

export interface ThreadUpdateInput {
  meta?: UpdateThreadMetaBody;
  policy?: UpdateThreadPolicyBody;
  issueId?: string | null;
}

export interface ThreadsPort {
  list(scope: CapabilityScope): Promise<ThreadSummary[]>;
  history(scope: CapabilityScope, query: ThreadHistoryQuery): Promise<ThreadHistoryPage>;
  search(scope: CapabilityScope, query: ThreadSearchQuery): Promise<ThreadSearchResult>;
  tail(scope: CapabilityScope, query: ThreadTailQuery): Promise<ManagerThreadTailItem[]>;
  wake?(
    scope: CapabilityScope,
    threadId: string,
    input: ThreadWakeInput,
  ): Promise<ThreadWakeResult>;
  queue?(scope: CapabilityScope, query: ThreadQueueQuery): Promise<ThreadQueueItem[]>;
  addAgent?(scope: CapabilityScope, threadId: string, agentId: string): Promise<ThreadSummary>;
  removeAgent?(scope: CapabilityScope, threadId: string, agentId: string): Promise<ThreadSummary>;
  create?(scope: CapabilityScope, input: ThreadCreateInput): Promise<ThreadSummary>;
  update?(
    scope: CapabilityScope,
    threadId: string,
    input: ThreadUpdateInput,
  ): Promise<ThreadSummary>;
  remove?(scope: CapabilityScope, threadId: string): Promise<void>;
}
