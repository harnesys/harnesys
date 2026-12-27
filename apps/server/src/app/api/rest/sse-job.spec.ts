import { describe, expect, test } from 'bun:test';
import { ConflictException } from '@harnesys/brix';
import { streamJobSse } from './sse-job.ts';

function parseErrorFrame(text: string): Record<string, unknown> {
  const dataLine = text.split('\n').find((line) => line.startsWith('data: '));
  if (dataLine === undefined) {
    throw new Error('missing SSE data line');
  }
  return JSON.parse(dataLine.slice('data: '.length)) as Record<string, unknown>;
}

describe('streamJobSse error frames', () => {
  test('uses the standard error envelope for job failures', async () => {
    const response = streamJobSse('job.result', 'Job failed', async () => {
      throw new ConflictException('already running');
    });
    const text = await response.text();
    const body = parseErrorFrame(text);
    expect(body).toMatchObject({
      statusCode: 409,
      errorCode: 'CONFLICT',
      message: 'already running',
    });
    expect(typeof body.path).toBe('string');
    expect(typeof body.timestamp).toBe('string');
  });

  test('keeps a 500 envelope with the fallback message for unknown errors', async () => {
    const response = streamJobSse('job.result', 'Job failed', async () => {
      throw new Error('boom');
    });
    const text = await response.text();
    const event = text.split('\n').find((line) => line.startsWith('event: '));
    expect(event).toBe('event: error');
    const body = parseErrorFrame(text);
    expect(body).toMatchObject({
      statusCode: 500,
      errorCode: 'INTERNAL_ERROR',
      message: 'Job failed',
    });
  });
});
