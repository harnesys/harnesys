export interface ThreadSearchRequest {
  orgId: string;
  query: string;
  threadId?: string;
  agentId?: string;
  limit?: number;
  conversationalOnly?: boolean;
  excludeHiddenThreads?: boolean;
}

export interface ThreadSearchHit {
  threadId: string;
  threadSeq: number;
  role: 'user' | 'assistant';
  author?: string;
  text: string;
  runId?: string;
  seq?: number;
}

export interface ThreadSearchResult {
  hits: ThreadSearchHit[];
  hasMore: boolean;
}

export abstract class ThreadSearchPort {
  abstract search(request: ThreadSearchRequest): Promise<ThreadSearchResult>;
}
