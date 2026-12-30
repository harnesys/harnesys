import { describe, expect, test } from 'bun:test';
import type { ToolContext } from '../../ports/tools.ts';
import { fetchTool, isPrivateIpAddress } from './fetch.ts';
import { webCapability } from './index.ts';

const ctx: ToolContext = { cwd: '/tmp', paths: { allow: [] } };

describe('isPrivateIpAddress', () => {
  test('identifies loopback, private, link-local, metadata, and IPv4-mapped IPv6 addresses', () => {
    for (const ip of [
      '127.0.0.1',
      '127.255.255.254',
      '0.0.0.0',
      '10.0.0.1',
      '172.16.0.1',
      '172.31.255.254',
      '192.168.1.1',
      '169.254.169.254',
      '100.64.0.1',
      '198.18.0.1',
      '224.0.0.1',
      '::1',
      '::',
      '0:0:0:0:0:0:0:1',
      '::ffff:127.0.0.1',
      '::ffff:7f00:1',
      '::ffff:169.254.169.254',
      '::ffff:10.0.0.1',
      'fe80::1',
      'fc00::1',
      'fd12:3456::1',
      'ff02::1',
      '64:ff9b::127.0.0.1',
    ]) {
      expect(isPrivateIpAddress(ip)).toBe(true);
    }
    for (const ip of [
      '93.184.216.34',
      '1.1.1.1',
      '8.8.8.8',
      '2606:2800:220:1:248:1893:25c8:1946',
    ]) {
      expect(isPrivateIpAddress(ip)).toBe(false);
    }
  });
});

describe('fetchTool SSRF, redirect, and body-cap hardening', () => {
  test('blocks private/loopback/metadata IPs and localhost by default', async () => {
    let called = 0;
    const tool = fetchTool({
      lookup: async () => ['93.184.216.34'],
      fetchImpl: async () => {
        called += 1;
        return new Response('ok');
      },
    });
    for (const url of [
      'http://127.0.0.1/admin',
      'http://localhost:8080/health',
      'http://sub.localhost/secret',
      'http://169.254.169.254/latest/meta-data/',
      'http://10.0.0.5/internal',
      'http://192.168.1.1/',
      'http://[::1]/',
      'http://[::ffff:127.0.0.1]/',
      'http://[::ffff:169.254.169.254]/',
      'http://[fe80::1]/',
    ]) {
      await expect(tool.execute({ url }, ctx)).rejects.toThrow(/private or loopback/);
    }
    expect(called).toBe(0);
  });

  test('blocks hostnames resolving via DNS to private or IPv4-mapped IPv6 addresses', async () => {
    let called = 0;
    const tool = fetchTool({
      lookup: async (host) =>
        host === 'rebind.example.com' ? ['93.184.216.34', '::ffff:169.254.169.254'] : ['127.0.0.1'],
      fetchImpl: async () => {
        called += 1;
        return new Response('ok');
      },
    });
    await expect(tool.execute({ url: 'https://rebind.example.com/data' }, ctx)).rejects.toThrow(
      /private or loopback/,
    );
    expect(called).toBe(0);
  });

  test('validates every manual redirect hop and blocks redirects to private hosts', async () => {
    const seen: string[] = [];
    const tool = fetchTool({
      lookup: async (host) => (host === 'public.example.com' ? ['93.184.216.34'] : ['127.0.0.1']),
      fetchImpl: async (url, init) => {
        expect(init?.redirect).toBe('manual');
        seen.push(String(url));
        return new Response('', {
          status: 302,
          headers: { location: 'http://169.254.169.254/latest/meta-data/' },
        });
      },
    });
    await expect(tool.execute({ url: 'https://public.example.com/start' }, ctx)).rejects.toThrow(
      /private or loopback/,
    );
    expect(seen).toEqual(['https://public.example.com/start']);
  });

  test('enforces max 5 redirect hops and strips sensitive headers across origins', async () => {
    const receivedHeaders: Array<Record<string, string>> = [];
    const tool = fetchTool({
      lookup: async () => ['93.184.216.34'],
      fetchImpl: async (url, init) => {
        receivedHeaders.push((init?.headers ?? {}) as Record<string, string>);
        if (String(url) === 'https://a.example.com/1') {
          return new Response('', {
            status: 302,
            headers: { location: 'https://b.example.com/2' },
          });
        }
        return new Response('final', { status: 200 });
      },
    });
    const res = (await tool.execute(
      {
        url: 'https://a.example.com/1',
        headers: { Authorization: 'Bearer secret', 'X-Custom': 'keep' },
      },
      ctx,
    )) as { status: number; body: string };
    expect(res.status).toBe(200);
    expect(res.body).toBe('final');
    expect(receivedHeaders[0]).toMatchObject({
      Authorization: 'Bearer secret',
      'X-Custom': 'keep',
    });
    expect(receivedHeaders[1]).toEqual({ 'X-Custom': 'keep' });

    const loopTool = fetchTool({
      lookup: async () => ['93.184.216.34'],
      fetchImpl: async () =>
        new Response('', {
          status: 302,
          headers: { location: 'https://a.example.com/loop' },
        }),
    });
    await expect(loopTool.execute({ url: 'https://a.example.com/loop' }, ctx)).rejects.toThrow(
      /too many redirects/,
    );
  });

  test('caps streamed response body size', async () => {
    const tool = fetchTool({
      maxResponseBytes: 100,
      lookup: async () => ['93.184.216.34'],
      fetchImpl: async () => {
        const stream = new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(new Uint8Array(60).fill(65));
            controller.enqueue(new Uint8Array(60).fill(66));
            controller.close();
          },
        });
        return new Response(stream, { status: 200 });
      },
    });
    await expect(tool.execute({ url: 'https://public.example.com/big' }, ctx)).rejects.toThrow(
      /exceeds 100 bytes/,
    );
  });

  test('allows private network when allowPrivateNetwork is true and webCapability wires the flag', async () => {
    const tool = fetchTool({
      allowPrivateNetwork: true,
      fetchImpl: async () => new Response('local-ok', { status: 200 }),
    });
    const res = (await tool.execute({ url: 'http://127.0.0.1:8080/ok' }, ctx)) as {
      status: number;
      body: string;
    };
    expect(res.status).toBe(200);
    expect(res.body).toBe('local-ok');

    const deniedPack = webCapability.create({
      spec: { allowPrivateNetwork: false },
      ports: {},
      scope: { orgId: 'o1', threadId: 't1', agentId: 'a1', sourceIds: [] },
    });
    const fetchFromPack = deniedPack.tools?.find((t) => t.name === 'fetch');
    expect(fetchFromPack).toBeDefined();
    await expect(fetchFromPack?.execute({ url: 'http://127.0.0.1:1/' }, ctx)).rejects.toThrow(
      /private or loopback/,
    );
  });

  test('OS sandbox network deny asks for unknown hosts and allows listed ones', async () => {
    const tool = fetchTool({
      netHost: ({ host, allowlistForced }) => {
        if (host === 'api.github.com') {
          return 'allow';
        }
        return allowlistForced ? 'ask' : 'pass';
      },
    });
    const sandboxed = {
      cwd: '/tmp',
      osSandbox: { mode: 'os' as const, network: 'deny' as const },
    };
    expect(await tool.gate?.({ url: 'https://api.github.com/repos' }, sandboxed)).toEqual({
      decision: 'allow',
    });
    expect(await tool.gate?.({ url: 'https://example.com/' }, sandboxed)).toEqual({
      decision: 'ask',
      subject: { network: { host: 'example.com' } },
    });
  });
});
