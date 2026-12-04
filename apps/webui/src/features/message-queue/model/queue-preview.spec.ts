import { describe, expect, test } from 'bun:test';
import type { ThreadQueueItem } from '@/shared/api';
import { queueItemPreview } from './queue-preview.ts';

function item(text: string, origin?: string): ThreadQueueItem {
  return {
    itemId: 'item-1',
    text,
    ...(origin === undefined ? {} : { origin }),
    queuedAt: '2026-12-04T10:00:00.000Z',
  };
}

describe('queueItemPreview', () => {
  test('plain human text is returned unchanged', () => {
    expect(queueItemPreview(item('Please review the deploy'))).toBe('Please review the deploy');
  });

  test('a background event renders the kind, source and status', () => {
    const text =
      '<event kind="background" source="Probe" code="b4b3b9f4" status="finished">\n<body>\nAll checks passed\n</body>\n</event>';
    const preview = queueItemPreview(item(text, 'background-agent'));
    expect(preview).toBe('Background · Probe · finished — All checks passed');
    expect(preview).not.toContain('<');
  });

  test('a background event with a title prefers the title over the body', () => {
    const text =
      '<event kind="background" source="Probe" status="finished">\n<title>Crash probe</title>\n<body>\nAll checks passed\n</body>\n</event>';
    expect(queueItemPreview(item(text, 'background-agent'))).toBe(
      'Background · Probe · finished — Crash probe',
    );
  });

  test('an issue event renders the kind, source, status and title', () => {
    const text =
      '<issue id="aaaa1111-2222-3333-4444-555555555555" status="IN_PROGRESS" board="News">\nFix the flaky test\n\nlabels: bug\n</issue>';
    expect(queueItemPreview(item(text, 'issue'))).toBe(
      'Issue · News · IN_PROGRESS — Fix the flaky test',
    );
  });

  test('malformed event text is returned unchanged', () => {
    const text = '<event kind="background" source="Probe" status="finished"';
    expect(queueItemPreview(item(text, 'background-agent'))).toBe(text);
  });
});
