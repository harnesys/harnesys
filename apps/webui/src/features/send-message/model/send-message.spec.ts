import { afterEach, describe, expect, test } from 'bun:test';
import { useSessionStore } from '@/entities/session';
import { ApiError } from '@/shared/api';
import { submitComposer } from '@/widgets/chat-composer/model/composer-submit';
import { rejectAsk } from './hitl-actions';
import { sendMessage } from './send-message';

function stubFetch(handler: () => Promise<Response>): typeof fetch {
  return Object.assign(handler, { preconnect: () => undefined });
}

describe('sendMessage failure rollback and rejectAsk error propagation', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
    useSessionStore.getState().resetAll();
  });

  test('sendMessage removes optimistic user event and rethrows on server failure', async () => {
    globalThis.fetch = stubFetch(() =>
      Promise.resolve(
        new Response(JSON.stringify({ message: 'Internal failure' }), {
          status: 500,
          headers: { 'Content-Type': 'application/json' },
        }),
      ),
    );

    let failed = false;
    await expect(
      sendMessage({
        threadId: 'thread-1',
        content: 'Draft text that must not vanish',
        onFailure: () => {
          failed = true;
        },
      }),
    ).rejects.toBeInstanceOf(ApiError);

    expect(failed).toBe(true);
    await Bun.sleep(25);
    const events = useSessionStore.getState().eventsOf('thread-1');
    expect(events.some((event) => event.type === 'user')).toBe(false);
    expect(events.some((event) => event.type === 'error' && event.code === 'send_failed')).toBe(
      true,
    );
    expect(useSessionStore.getState().activeRuns['thread-1']).toBeUndefined();
  });

  test('submitComposer preserves composer draft and restores quote when sendMessage fails', async () => {
    globalThis.fetch = stubFetch(() =>
      Promise.resolve(
        new Response(JSON.stringify({ message: 'Network down' }), {
          status: 503,
          headers: { 'Content-Type': 'application/json' },
        }),
      ),
    );

    let cleared = false;
    let restoredQuote = false;
    let sending = false;

    submitComposer({
      payload: {
        text: 'Keep my draft',
        skills: [],
        attachments: [],
        mentionedActorIds: [],
      },
      files: [],
      threadId: 'thread-2',
      quote: { threadSeq: 1, author: 'Assistant', text: 'quoted' },
      mode: 'chat',
      disabled: false,
      setSending: (next) => {
        sending = next;
      },
      clear: () => {
        cleared = true;
      },
      clearQuote: () => {},
      restoreQuote: () => {
        restoredQuote = true;
      },
    });

    await Bun.sleep(20);
    expect(sending).toBe(false);
    expect(cleared).toBe(false);
    expect(restoredQuote).toBe(true);
  });

  test('rejectAsk propagates backend errors instead of swallowing them silently', async () => {
    globalThis.fetch = stubFetch(() =>
      Promise.resolve(
        new Response(JSON.stringify({ message: 'Server unavailable' }), {
          status: 503,
          headers: { 'Content-Type': 'application/json' },
        }),
      ),
    );

    await expect(
      rejectAsk('thread-3', { askId: 'ask-1', runId: 'run-1' }, 'cancelled'),
    ).rejects.toBeInstanceOf(ApiError);
  });
});
