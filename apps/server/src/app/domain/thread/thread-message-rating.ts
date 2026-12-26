import type { ThreadMessageRatingValue } from '@harnesys/contracts';

export interface ThreadMessageRatingRecord {
  orgId: string;
  threadId: string;
  threadSeq: number;
  actorId: string;
  value: ThreadMessageRatingValue;
  createdAt: string;
  updatedAt: string;
}

export interface ThreadMessageRatingUpsert {
  orgId: string;
  threadId: string;
  threadSeq: number;
  actorId: string;
  value: ThreadMessageRatingValue;
  at: string;
}

export interface ThreadMessageRatingMessage {
  threadSeq: number;
  type: string;
  agentId?: string;
}
