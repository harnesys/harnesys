import { describe, expect, test } from 'bun:test';
import { AddonError } from '@harnesys/sdk';
import {
  type GmailMessageWire,
  type GmailPartWire,
  messageSummaryOf,
  resolveAttachment,
} from './gmail-message.ts';

function messageWith(payload: GmailPartWire | undefined): GmailMessageWire {
  return { id: 'msg-1', threadId: 'thread-1', payload };
}

const twoFiles = messageWith({
  mimeType: 'multipart/mixed',
  parts: [
    { mimeType: 'text/plain', partId: '0', body: { data: 'aGVsbG8' } },
    {
      partId: '1',
      filename: 'invoice.pdf',
      mimeType: 'application/pdf',
      body: { attachmentId: 'att-a', size: 12 },
    },
    {
      partId: '2',
      filename: 'notes.txt',
      mimeType: 'text/plain',
      body: { attachmentId: 'att-b', size: 4 },
    },
  ],
});

describe('messageSummaryOf attachments', () => {
  test('keeps the stable partId next to the current attachmentId', () => {
    expect(messageSummaryOf(twoFiles).attachments).toEqual([
      {
        partId: '1',
        attachmentId: 'att-a',
        filename: 'invoice.pdf',
        mimeType: 'application/pdf',
        size: 12,
      },
      {
        partId: '2',
        attachmentId: 'att-b',
        filename: 'notes.txt',
        mimeType: 'text/plain',
        size: 4,
      },
    ]);
  });
});

describe('resolveAttachment', () => {
  test('uses partId when Gmail has rotated attachmentId', () => {
    const resolved = resolveAttachment(twoFiles, { partId: '2', attachmentId: 'stale' });
    expect(resolved.attachmentId).toBe('att-b');
    expect(resolved.filename).toBe('notes.txt');
  });

  test('uses a unique filename', () => {
    expect(resolveAttachment(twoFiles, { filename: 'invoice.pdf' }).partId).toBe('1');
  });

  test('accepts a stale attachmentId when the message has one attachment', () => {
    const wire = messageWith({
      partId: '1',
      filename: 'only.pdf',
      mimeType: 'application/pdf',
      body: { attachmentId: 'fresh-id', size: 8 },
    });
    const resolved = resolveAttachment(wire, { attachmentId: 'id-from-an-earlier-read' });
    expect(resolved.attachmentId).toBe('fresh-id');
  });

  test('rejects a stale attachmentId when several attachments are present', () => {
    expect(() => resolveAttachment(twoFiles, { attachmentId: 'id-from-an-earlier-read' })).toThrow(
      AddonError,
    );
  });

  test('rejects a filename that matches more than one part', () => {
    const wire = messageWith({
      mimeType: 'multipart/mixed',
      parts: [
        {
          partId: '1',
          filename: 'file.bin',
          mimeType: 'application/octet-stream',
          body: { attachmentId: 'a', size: 1 },
        },
        {
          partId: '2',
          filename: 'file.bin',
          mimeType: 'application/octet-stream',
          body: { attachmentId: 'b', size: 2 },
        },
      ],
    });
    expect(() => resolveAttachment(wire, { filename: 'file.bin' })).toThrow(AddonError);
  });
});
