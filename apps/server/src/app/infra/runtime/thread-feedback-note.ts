import type { LlmNoteProvider } from 'harnesys';
import { contextNoteProvider } from 'harnesys';
import type { ThreadRecord } from '../../domain/thread/thread.ts';
import type { ThreadMessageRatingRecord } from '../../domain/thread/thread-message-rating.ts';
import type { ThreadMessageRatingRepositoryPort } from '../../domain/thread/thread-message-rating-repository.port.ts';
import type { ThreadRepositoryPort } from '../../domain/thread/thread-repository.port.ts';

export const THREAD_FEEDBACK_DELIVERED_KEY = 'messageFeedbackDelivered';

export interface ThreadFeedbackNoteDeps {
  orgId: string;
  threadId: string;
  threads: ThreadRepositoryPort;
  ratings: ThreadMessageRatingRepositoryPort;
}

function ratingKeyOf(row: ThreadMessageRatingRecord): string {
  return `${row.threadSeq}:${row.actorId}`;
}

function deliveredMapOf(raw: unknown): Record<string, string> {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return {};
  }
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (typeof value === 'string') {
      out[key] = value;
    }
  }
  return out;
}

async function pendingRatingsOf(
  deps: ThreadFeedbackNoteDeps,
  ratings: readonly ThreadMessageRatingRecord[],
  delivered: Readonly<Record<string, string>>,
  agentId: string,
): Promise<ThreadMessageRatingRecord[]> {
  const messages = await deps.ratings.findMessages(deps.orgId, deps.threadId, [
    ...new Set(ratings.map((row) => row.threadSeq)),
  ]);
  const messagesBySeq = new Map(
    messages
      .filter((message) => message.type !== 'user')
      .map((message) => [message.threadSeq, message] as const),
  );
  return ratings.filter((row) => {
    const message = messagesBySeq.get(row.threadSeq);
    if (message === undefined) {
      return false;
    }
    if (message.agentId !== undefined && message.agentId !== agentId) {
      return false;
    }
    return delivered[ratingKeyOf(row)] !== row.updatedAt;
  });
}

function nextDeliveredMapOf(
  ratings: readonly ThreadMessageRatingRecord[],
  pending: readonly ThreadMessageRatingRecord[],
  delivered: Readonly<Record<string, string>>,
): Record<string, string> {
  const pendingKeys = new Set(pending.map(ratingKeyOf));
  const next: Record<string, string> = {};
  for (const row of ratings) {
    const key = ratingKeyOf(row);
    if (pendingKeys.has(key) || delivered[key] === row.updatedAt) {
      next[key] = row.updatedAt;
    }
  }
  return next;
}

function deliveredChanged(
  previous: Readonly<Record<string, string>>,
  next: Readonly<Record<string, string>>,
): boolean {
  const previousKeys = Object.keys(previous);
  if (previousKeys.length !== Object.keys(next).length) {
    return true;
  }
  return previousKeys.some((key) => previous[key] !== next[key]);
}

async function saveDelivered(
  deps: ThreadFeedbackNoteDeps,
  thread: ThreadRecord,
  ratings: readonly ThreadMessageRatingRecord[],
  pending: readonly ThreadMessageRatingRecord[],
  delivered: Readonly<Record<string, string>>,
): Promise<void> {
  const next = nextDeliveredMapOf(ratings, pending, delivered);
  if (!deliveredChanged(delivered, next)) {
    return;
  }
  await deps.threads.patch(deps.orgId, deps.threadId, {
    metadata: { ...thread.metadata, [THREAD_FEEDBACK_DELIVERED_KEY]: next },
  });
}

function feedbackTextOf(pending: readonly ThreadMessageRatingRecord[]): string {
  const liked = pending.some((row) => row.value === 1);
  const disliked = pending.some((row) => row.value === 0);
  return [
    ...(liked ? ['The user liked your previous answer.'] : []),
    ...(disliked ? ['The user disliked your previous answer.'] : []),
  ].join('\n');
}

function revisionOf(pending: readonly ThreadMessageRatingRecord[]): string {
  return pending
    .map((row) => `${ratingKeyOf(row)}@${row.updatedAt}:${row.value}`)
    .sort()
    .join('|');
}

export function createThreadFeedbackNote(deps: ThreadFeedbackNoteDeps): LlmNoteProvider {
  return contextNoteProvider('message_feedback', async (ctx) => {
    const thread = await deps.threads.findById(deps.orgId, deps.threadId);
    if (thread === undefined) {
      return [];
    }
    const ratings = await deps.ratings.listByThread(deps.orgId, deps.threadId);
    if (ratings.length === 0) {
      return [];
    }
    const delivered = deliveredMapOf(thread.metadata[THREAD_FEEDBACK_DELIVERED_KEY]);
    if (thread.policy.messageFeedback === false) {
      await saveDelivered(deps, thread, ratings, ratings, delivered);
      return [];
    }
    const pending = await pendingRatingsOf(deps, ratings, delivered, ctx.agentId);
    if (pending.length === 0) {
      return [];
    }
    await saveDelivered(deps, thread, ratings, pending, delivered);
    return [
      {
        tag: 'message-feedback',
        text: feedbackTextOf(pending),
        revision: revisionOf(pending),
      },
    ];
  });
}
