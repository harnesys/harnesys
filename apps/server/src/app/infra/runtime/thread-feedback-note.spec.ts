import { describe, expect, test } from 'bun:test';
import type { LlmNoteContext, LlmNoteProvider } from 'harnesys';
import { MemoryThreads, memoryThread } from '../../application/threads/thread.fakes.ts';
import type {
  ThreadMessageRatingMessage,
  ThreadMessageRatingRecord,
} from '../../domain/thread/thread-message-rating.ts';
import { ThreadMessageRatingRepositoryPort } from '../../domain/thread/thread-message-rating-repository.port.ts';
import { createThreadFeedbackNote, THREAD_FEEDBACK_DELIVERED_KEY } from './thread-feedback-note.ts';

const ORG = 'org-1';
const THREAD = 'thread-1';

function ctxFor(agentId = 'agent-1'): LlmNoteContext {
  return {
    agentId,
    runId: 'run-1',
    sessionId: THREAD,
    nodeId: 'start',
    steps: 0,
    state: {},
  } as LlmNoteContext;
}

class FakeRatings extends ThreadMessageRatingRepositoryPort {
  readonly rows: ThreadMessageRatingRecord[] = [];
  readonly messages = new Map<number, ThreadMessageRatingMessage>();
  async listByActor() {
    return [];
  }
  async listByThread() {
    return this.rows;
  }
  async findMessages(_orgId: string, _threadId: string, threadSeqs: readonly number[]) {
    return threadSeqs
      .map((threadSeq) => this.messages.get(threadSeq))
      .filter((message): message is ThreadMessageRatingMessage => message !== undefined);
  }
  async findEventType() {
    return 'run.completed';
  }
  async upsert(): Promise<never> {
    throw new Error('unused');
  }
  async delete() {
    return false;
  }
}

function rating(
  threadSeq: number,
  actorId: string,
  value: 0 | 1,
  updatedAt = '2026-01-01T00:00:00.000Z',
): ThreadMessageRatingRecord {
  return {
    orgId: ORG,
    threadId: THREAD,
    threadSeq,
    actorId,
    value,
    createdAt: updatedAt,
    updatedAt,
  };
}

function build(policy: Record<string, unknown> = {}) {
  const threads = new MemoryThreads();
  threads.seed(
    memoryThread({
      id: THREAD,
      orgId: ORG,
      policy: policy as never,
      metadata: { title: 'kept' },
    }),
  );
  const ratings = new FakeRatings();
  const note: LlmNoteProvider = createThreadFeedbackNote({
    orgId: ORG,
    threadId: THREAD,
    threads,
    ratings,
  });
  return { note, ratings, threads };
}

describe('thread feedback context note', () => {
  test('delivers a like once on the next turn and records delivery', async () => {
    const { note, ratings, threads } = build();
    ratings.messages.set(9, { threadSeq: 9, type: 'run.completed', agentId: 'agent-1' });
    ratings.rows.push(rating(9, 'mike', 1));
    const notes = await note(ctxFor());
    expect(notes).toEqual([
      {
        tag: 'message-feedback',
        text: 'The user liked your previous answer.',
        revision: '9:mike@2026-01-01T00:00:00.000Z:1',
      },
    ]);
    const stored = await threads.findById(ORG, THREAD);
    expect(stored?.metadata.title).toBe('kept');
    expect(stored?.metadata[THREAD_FEEDBACK_DELIVERED_KEY]).toEqual({
      '9:mike': '2026-01-01T00:00:00.000Z',
    });
    expect(await note(ctxFor())).toEqual([]);
  });

  test('reports dislike and does not deliver ratings for another agent', async () => {
    const { note, ratings, threads } = build();
    ratings.messages.set(4, { threadSeq: 4, type: 'run.completed', agentId: 'agent-1' });
    ratings.messages.set(7, { threadSeq: 7, type: 'run.completed', agentId: 'agent-2' });
    ratings.rows.push(rating(4, 'mike', 0), rating(7, 'mike', 1));
    expect(await note(ctxFor('agent-1'))).toEqual([
      {
        tag: 'message-feedback',
        text: 'The user disliked your previous answer.',
        revision: '4:mike@2026-01-01T00:00:00.000Z:0',
      },
    ]);
    const stored = await threads.findById(ORG, THREAD);
    expect(stored?.metadata[THREAD_FEEDBACK_DELIVERED_KEY]).toEqual({
      '4:mike': '2026-01-01T00:00:00.000Z',
    });
    const other = await note(ctxFor('agent-2'));
    expect(other[0]?.text).toBe('The user liked your previous answer.');
  });

  test('absorbs feedback while disabled and only delivers ratings that arrive afterwards', async () => {
    const { note, ratings, threads } = build({ messageFeedback: false });
    ratings.messages.set(9, { threadSeq: 9, type: 'run.completed', agentId: 'agent-1' });
    ratings.rows.push(rating(9, 'mike', 1));
    expect(await note(ctxFor())).toEqual([]);
    expect((await threads.findById(ORG, THREAD))?.metadata[THREAD_FEEDBACK_DELIVERED_KEY]).toEqual({
      '9:mike': '2026-01-01T00:00:00.000Z',
    });
    await threads.patch(ORG, THREAD, { policy: { version: 2 } });
    expect(await note(ctxFor())).toEqual([]);
    ratings.messages.set(10, { threadSeq: 10, type: 'run.completed', agentId: 'agent-1' });
    ratings.rows.push(rating(10, 'mike', 0));
    expect((await note(ctxFor()))[0]?.text).toBe('The user disliked your previous answer.');
  });
});
