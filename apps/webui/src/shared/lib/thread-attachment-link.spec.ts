import { describe, expect, test } from 'bun:test';
import {
  attachmentPlaceholder,
  parseThreadAttachmentHref,
  resolveAttachmentPlaceholders,
  stripThreadAttachmentLinks,
  threadAttachmentHref,
  threadAttachmentMarkdownLink,
} from './thread-attachment-link';

const THREAD = '11111111-1111-4111-8111-111111111111';
const ATTACHMENT = '22222222-2222-4222-8222-222222222222';

describe('thread attachment links', () => {
  test('builds and parses a thread attachment href', () => {
    const href = threadAttachmentHref(THREAD, ATTACHMENT);
    expect(href).toBe(`thread-attachment:${THREAD}:${ATTACHMENT}`);
    expect(parseThreadAttachmentHref(href)).toEqual({
      threadId: THREAD,
      attachmentId: ATTACHMENT,
    });
  });

  test('rejects hrefs that are not thread attachment links', () => {
    expect(parseThreadAttachmentHref('https://example.com')).toBeNull();
    expect(parseThreadAttachmentHref('thread-attachment:')).toBeNull();
    expect(parseThreadAttachmentHref('thread-attachment:only-one')).toBeNull();
    expect(parseThreadAttachmentHref('mention:ada')).toBeNull();
  });

  test('strips pasted file links and keeps surrounding prose readable', () => {
    const href = threadAttachmentHref(THREAD, ATTACHMENT);
    expect(stripThreadAttachmentLinks(`Review [Pasted text.txt](${href}) carefully`)).toBe(
      'Review carefully',
    );
    expect(stripThreadAttachmentLinks(`Review [Pasted text.txt](${href}), then answer`)).toBe(
      'Review, then answer',
    );
  });

  test('strips multiple links and escaped labels', () => {
    const href = threadAttachmentHref(THREAD, ATTACHMENT);
    expect(
      stripThreadAttachmentLinks(
        `[Pasted \\[one\\].txt](${href}) and [Pasted text 2.txt](${href})`,
      ),
    ).toBe('and');
  });

  test('keeps regular markdown links and plain file names', () => {
    const text = 'See [notes.md](/tmp/notes.md) and Pasted text.txt';
    expect(stripThreadAttachmentLinks(text)).toBe(text);
  });

  test('resolves attachment placeholders into markdown links at their original spot', () => {
    const token = 'token-1';
    const text = `Check ${attachmentPlaceholder(token, 'Pasted [text].txt')} now`;
    const resolved = resolveAttachmentPlaceholders(text, (placeholderToken, label) =>
      placeholderToken === token ? threadAttachmentMarkdownLink(label, THREAD, ATTACHMENT) : null,
    );
    expect(resolved).toBe(
      `Check [Pasted \\[text\\].txt](${threadAttachmentHref(THREAD, ATTACHMENT)}) now`,
    );
    expect(stripThreadAttachmentLinks(resolved)).toBe('Check now');
  });

  test('falls back to the chip label when a placeholder was not uploaded', () => {
    expect(
      resolveAttachmentPlaceholders(attachmentPlaceholder('gone', 'Pasted text.txt'), () => null),
    ).toBe('Pasted text.txt');
  });
});
