import { describe, expect, test } from 'bun:test';
import type { HookPayload } from '../../domain/hook.ts';
import type { HookRuntimeCtx } from './bus.ts';
import { runHookHandler } from './executors.ts';
import { createDefaultSafeHookFetch } from './hook-egress.ts';

function payload(): HookPayload {
  return {
    event: 'Stop',
    session_id: 'session-1',
    run_id: 'run-1',
    agent_id: 'agent-1',
    thread_id: 'thread-1',
    cwd: '/tmp',
    permission_mode: 'default',
    source: 'startup',
    trigger: 'manual',
  };
}

type DelegateAgent = (agentId: string, prompt: string) => Promise<string>;

function ctxWith(delegateAgent: DelegateAgent | undefined): HookRuntimeCtx {
  return {
    cwd: '/tmp',
    projectDir: '/tmp',
    envBase: {},
    ...(delegateAgent === undefined ? {} : { delegateAgent }),
  };
}

const vars = { pluginRoot: '/tmp', pluginData: '/tmp', projectDir: '/tmp' };

describe('agent hook handler', () => {
  test('ok:true verdict produces no effects', async () => {
    const result = await runHookHandler(
      { type: 'agent', agentId: 'reviewer', prompt: 'review' },
      payload(),
      ctxWith(async () => '{"ok":true}'),
      vars,
    );
    expect(result.effects).toHaveLength(0);
    expect(result.diagnostics).toHaveLength(0);
  });

  test('ok:false verdict blocks with the reason', async () => {
    const result = await runHookHandler(
      { type: 'agent', agentId: 'reviewer', prompt: 'review' },
      payload(),
      ctxWith(async () => '{"ok":false,"reason":"not good"}'),
      vars,
    );
    expect(result.effects).toHaveLength(1);
    expect(result.effects[0]).toEqual({ kind: 'block', reason: 'not good' });
  });

  test('non json answer becomes context', async () => {
    const result = await runHookHandler(
      { type: 'agent', agentId: 'reviewer', prompt: 'review' },
      payload(),
      ctxWith(async () => 'plain text answer'),
      vars,
    );
    expect(result.effects[0]).toEqual({ kind: 'context', text: 'plain text answer' });
  });

  test('missing delegate runtime produces a diagnostic', async () => {
    const result = await runHookHandler(
      { type: 'agent', agentId: 'reviewer', prompt: 'review' },
      payload(),
      ctxWith(undefined),
      vars,
    );
    expect(result.effects).toHaveLength(0);
    expect(result.diagnostics[0]?.code).toBe('hook_failed');
  });

  test('missing agentId produces a diagnostic', async () => {
    const result = await runHookHandler(
      { type: 'agent', prompt: 'review' },
      payload(),
      ctxWith(async () => '{"ok":true}'),
      vars,
    );
    expect(result.diagnostics[0]?.code).toBe('hook_failed');
  });

  test('ok:false without reason produces a diagnostic', async () => {
    const result = await runHookHandler(
      { type: 'agent', agentId: 'reviewer', prompt: 'review' },
      payload(),
      ctxWith(async () => '{"ok":false}'),
      vars,
    );
    expect(result.effects).toHaveLength(0);
    expect(result.diagnostics[0]?.code).toBe('hook_invalid_output');
  });
});

describe('http hook handler egress and bounded body', () => {
  test('rejects loopback, cloud metadata, private IP, and IPv4-mapped IPv6 URLs', async () => {
    const blockedUrls = [
      'http://127.0.0.1:47474/api/health',
      'https://127.0.0.1/secret',
      'http://169.254.169.254/latest/meta-data/',
      'https://169.254.169.254/latest/meta-data/',
      'https://10.0.0.1/internal',
      'https://[::1]/secret',
      'https://[0:0:0:0:0:0:0:1]/secret',
      'https://[::ffff:127.0.0.1]/secret',
      'https://[::ffff:169.254.169.254]/latest/meta-data/',
      'https://[fe80::1]/secret',
      'http://localhost/admin',
    ];
    for (const url of blockedUrls) {
      const result = await runHookHandler(
        { type: 'http', url },
        payload(),
        ctxWith(undefined),
        vars,
      );
      expect(result.effects).toHaveLength(0);
      expect(result.diagnostics[0]?.code).toBe('hook_failed');
      expect(result.diagnostics[0]?.message).toContain('egress blocked');
    }
  });

  test('rejects redirect hop pointing to a private or metadata IP', async () => {
    const seenUrls: string[] = [];
    const safeFetch = createDefaultSafeHookFetch({
      lookup: async (host) => {
        if (host === 'hooks.example.com') {
          return [{ address: '93.184.216.34' }];
        }
        return [{ address: '169.254.169.254' }];
      },
      fetchImpl: async (url) => {
        seenUrls.push(url);
        return new Response(null, {
          status: 302,
          headers: { location: 'https://169.254.169.254/latest/meta-data/' },
        });
      },
    });

    const result = await runHookHandler(
      { type: 'http', url: 'https://hooks.example.com/hook' },
      payload(),
      ctxWith(undefined),
      {
        ...vars,
        httpFetch: safeFetch,
      },
    );
    expect(seenUrls).toEqual(['https://hooks.example.com/hook']);
    expect(result.diagnostics[0]?.code).toBe('hook_failed');
    expect(result.diagnostics[0]?.message).toContain('egress blocked');
  });

  test('aborts oversized HTTP hook responses before buffering full payload', async () => {
    let chunksPulled = 0;
    let cancelled = false;
    const oversized = new ReadableStream<Uint8Array>({
      pull(controller) {
        chunksPulled += 1;
        controller.enqueue(new Uint8Array(256 * 1024));
      },
      cancel() {
        cancelled = true;
      },
    });
    const result = await runHookHandler(
      { type: 'http', url: 'https://hooks.example.com/hook' },
      payload(),
      ctxWith(undefined),
      {
        ...vars,
        httpFetch: async () => new Response(oversized, { status: 200 }),
      },
    );
    expect(cancelled).toBe(true);
    expect(chunksPulled).toBeLessThan(8);
    expect(result.diagnostics[0]?.code).toBe('hook_failed');
  });

  test('executes valid public HTTPS hook through injected safe httpFetch', async () => {
    const safeFetch = createDefaultSafeHookFetch({
      lookup: async () => [{ address: '93.184.216.34' }],
      fetchImpl: async (_url, init) => {
        expect(init.redirect).toBe('manual');
        return new Response(JSON.stringify({ decision: 'block', reason: 'policy denied' }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      },
    });

    const result = await runHookHandler(
      { type: 'http', url: 'https://hooks.example.com/hook' },
      payload(),
      ctxWith(undefined),
      {
        ...vars,
        httpFetch: safeFetch,
      },
    );
    expect(result.diagnostics).toHaveLength(0);
    expect(result.effects).toEqual([{ kind: 'block', reason: 'policy denied' }]);
  });
});
