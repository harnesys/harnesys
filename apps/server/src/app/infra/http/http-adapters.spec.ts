import { describe, expect, test } from 'bun:test';
import { LocalWorkflowHttpExecutor } from '../workflows/runtime/local-workflow-http.executor.ts';

describe('LocalWorkflowHttpExecutor egress and streaming body cap', () => {
  test('blocks private and metadata URLs before calling fetch', async () => {
    let called = false;
    const executor = new LocalWorkflowHttpExecutor(async () => {
      called = true;
      return new Response('ok', { status: 200 });
    });

    for (const url of [
      'http://127.0.0.1:47474/api/health',
      'https://169.254.169.254/latest/meta-data/',
      'https://[::ffff:127.0.0.1]/secret',
      'https://[fe80::1]/secret',
    ]) {
      const outcome = await executor.execute({
        orgId: 'org-1',
        runId: 'run-1',
        stepPathKey: 'root/http',
        attempt: 1,
        method: 'GET',
        url,
        headers: {},
        timeoutMs: 5_000,
      });
      expect(outcome.status).toBe('failed');
      if (outcome.status === 'failed') {
        expect(outcome.details?.code).toBe('egress_blocked');
      }
    }
    expect(called).toBe(false);
  });

  test('blocks redirect hop to private IP', async () => {
    const seenUrls: string[] = [];
    const executor = new LocalWorkflowHttpExecutor(async (url, init) => {
      expect(init.redirect).toBe('manual');
      seenUrls.push(url.toString());
      return new Response(null, {
        status: 302,
        headers: { location: 'https://169.254.169.254/latest/meta-data/' },
      });
    });

    const outcome = await executor.execute({
      orgId: 'org-1',
      runId: 'run-1',
      stepPathKey: 'root/http',
      attempt: 1,
      method: 'GET',
      url: 'https://93.184.216.34/start',
      headers: {},
      timeoutMs: 5_000,
    });
    expect(seenUrls).toEqual(['https://93.184.216.34/start']);
    expect(outcome.status).toBe('failed');
    if (outcome.status === 'failed') {
      expect(outcome.details?.code).toBe('egress_blocked');
    }
  });

  test('aborts oversized streaming response before reading full payload', async () => {
    let pulled = 0;
    let cancelled = false;
    const executor = new LocalWorkflowHttpExecutor(async () => {
      const stream = new ReadableStream<Uint8Array>({
        pull(controller) {
          pulled += 1;
          controller.enqueue(new Uint8Array(2 * 1024 * 1024));
        },
        cancel() {
          cancelled = true;
        },
      });
      return new Response(stream, { status: 200 });
    });

    const outcome = await executor.execute({
      orgId: 'org-1',
      runId: 'run-1',
      stepPathKey: 'root/http',
      attempt: 1,
      method: 'GET',
      url: 'https://93.184.216.34/huge',
      headers: {},
      timeoutMs: 5_000,
    });
    expect(cancelled).toBe(true);
    expect(pulled).toBeLessThanOrEqual(6);
    expect(outcome.status).toBe('failed');
    if (outcome.status === 'failed') {
      expect(outcome.details?.code).toBe('response_too_large');
    }
  });
});
