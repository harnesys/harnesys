import { describe, expect, test } from 'bun:test';
import { threadEventText } from '@harnesys/studio-shared';
import { MemoryThreads, memoryThread } from './thread.fakes.ts';
import { DEFAULT_THREAD_TITLE } from './thread.helpers.ts';
import { applyDerivedThreadTitle } from './thread-title.ts';

function threadsWith(title: string): MemoryThreads {
  const threads = new MemoryThreads();
  threads.seed(memoryThread({ id: 't1', title }));
  return threads;
}

async function titleFromText(text: string): Promise<string | undefined> {
  const threads = threadsWith(DEFAULT_THREAD_TITLE);
  await applyDerivedThreadTitle({
    threads,
    orgId: 'org-1',
    thread: { id: 't1', kind: 'chat', title: DEFAULT_THREAD_TITLE },
    text,
  });
  return threads.rows.get('t1')?.title;
}

describe('applyDerivedThreadTitle', () => {
  test('names an untitled chat after the event title, not the event block', async () => {
    expect(
      await titleFromText(
        threadEventText({
          kind: 'trigger',
          source: 'harnesys.webhook',
          code: 'webhook.http',
          badge: 'Release hook',
          title: 'Release hook',
          body: 'body',
        }),
      ),
    ).toBe('Release hook');
  });

  test('falls back to the badge when the event carries no title', async () => {
    expect(
      await titleFromText(
        threadEventText({
          kind: 'background',
          source: 'researcher',
          code: 'spn-1',
          badge: 'stopped by user',
          status: 'stopped',
        }),
      ),
    ).toBe('stopped by user');
  });

  test('still derives a title from a legacy trigger message', async () => {
    const legacy = [
      '<trigger addon="harnesys.webhook" trigger="webhook.http" label="Release hook">',
      '<title>Release hook</title>',
      '<body>\nbody\n</body>',
      '</trigger>',
    ].join('\n');
    expect(await titleFromText(legacy)).toBe('Release hook');
  });

  test('keeps a title the user already set', async () => {
    const threads = threadsWith('My thread');
    await applyDerivedThreadTitle({
      threads,
      orgId: 'org-1',
      thread: { id: 't1', kind: 'chat', title: 'My thread' },
      text: threadEventText({
        kind: 'trigger',
        source: 'harnesys.webhook',
        code: 'webhook.http',
        badge: 'Release hook',
        body: 'body',
      }),
    });
    expect(threads.rows.get('t1')?.title).toBe('My thread');
  });

  test('falls back to the message text for plain messages', async () => {
    expect(await titleFromText('Hello there')).toBe('Hello there');
  });

  test('derives a plain title from entity links and file links', async () => {
    expect(await titleFromText('[Getting started](entity:board:2510ca00) удали эту доску')).toBe(
      'Getting started удали эту доску',
    );
    expect(await titleFromText('open [app.ts](/Users/me/app.ts) please')).toBe(
      'open app.ts please',
    );
  });

  test('keeps escaped brackets inside a link label', async () => {
    expect(await titleFromText('[Fix \\[BUG\\] login](entity:thread:thr-1) now')).toBe(
      'Fix [BUG] login now',
    );
  });
});
