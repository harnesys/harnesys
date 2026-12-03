import type { MessageQuote } from '@harnesys/contracts';
import type { Attachment } from 'harnesys';

export interface QueuedThreadMessage {
  itemId: string;
  threadId: string;
  threadSeq: number | null;
  targetAgentId: string | null;
  targetRunId: string | null;
  text: string;
  attachments: Attachment[] | null;
  origin: string | null;
  clientEventId: string | null;
  mode: string | null;
  quote: MessageQuote | null;
  mentionedActorIds: string[];
  queuedAt: string;
  deliveredAt: string | null;
}

export interface EnqueueThreadMessageInput {
  threadId: string;
  threadSeq?: number | null;
  text: string;
  attachments?: Attachment[] | null;
  origin?: string | null;
  clientEventId?: string | null;
  mode?: string | null;
  quote?: MessageQuote | null;
  author?: {
    provider: string;
    providerUserId: string;
    displayName: string;
    actorId?: string;
  } | null;
  targetAgentIds?: string[];
  mentionedActorIds?: string[];
  threadScoped?: boolean;
  targetRunId?: string | null;
}

export interface EnqueueThreadMessageResult {
  threadSeq: number | null;
  itemIds: string[];
  duplicate: boolean;
}

export interface ThreadConversationEvent {
  threadSeq: number;
  type: string;
  metadata: Record<string, unknown>;
}

export interface EnqueuedThreadMessage {
  result: EnqueueThreadMessageResult;
  event?: ThreadConversationEvent;
}
