import { describe, expect, test } from 'bun:test';
import { ResponseTooLargeError, readBoundedBytes, readBoundedText } from './bounded-body.ts';

describe('readBoundedBytes', () => {
  test('reads exact body up to maxBytes', async () => {
    const payload = new Uint8Array([1, 2, 3, 4, 5]);
    const response = new Response(payload, { headers: { 'content-length': '5' } });
    const bytes = await readBoundedBytes(response, 5);
    expect(bytes).toEqual(payload);
  });

  test('rejects immediately on oversized Content-Length without pulling chunks', async () => {
    let pulled = 0;
    let cancelled = false;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulled += 1;
        controller.enqueue(new Uint8Array(64));
      },
      cancel() {
        cancelled = true;
      },
    });
    const response = new Response(stream, {
      headers: { 'content-length': '10000' },
    });

    await expect(readBoundedBytes(response, 100)).rejects.toBeInstanceOf(ResponseTooLargeError);
    expect(pulled).toBe(0);
    expect(cancelled).toBe(true);
  });

  test('aborts oversized chunked stream before reading remaining chunks', async () => {
    let pulled = 0;
    let cancelled = false;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulled += 1;
        if (pulled <= 20) {
          controller.enqueue(new Uint8Array(50));
        } else {
          controller.close();
        }
      },
      cancel() {
        cancelled = true;
      },
    });
    const response = new Response(stream);

    await expect(readBoundedBytes(response, 120)).rejects.toBeInstanceOf(ResponseTooLargeError);
    expect(cancelled).toBe(true);
    expect(pulled).toBeLessThan(10);
  });

  test('readBoundedText decodes UTF-8 payloads within limit', async () => {
    const response = new Response('{"ok":true}');
    const text = await readBoundedText(response, 64);
    expect(text).toBe('{"ok":true}');
  });
});
