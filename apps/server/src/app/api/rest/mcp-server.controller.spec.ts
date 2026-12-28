// biome-ignore-all lint/style/noExcessiveLinesPerFile: controller HTTP, SSE and token admin coverage stays together
import { describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { BrixContext } from '@harnesys/brix';
import { AskUserInterrupt, tool } from 'harnesys';
import type { Principal } from '../../domain/identity/principal.ts';
import type { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import { ScopedTokenStore } from '../../infra/mcp-server/scoped-token.ts';
import { InMemoryMcpToolHost } from '../../infra/mcp-server/tool-host.ts';
import {
  IssueMcpTokenBodySchema,
  McpServerController,
  McpTokenAdminController,
} from './mcp-server.controller.ts';

function tempLayout(): { layout: HostFsLayoutPort; root: string } {
  const root = mkdtempSync(join(tmpdir(), 'harnesys-mcp-http-'));
  const layout = {
    orgDir: (orgId: string) => join(root, 'orgs', orgId),
    ensureOrgDir: (orgId: string) => {
      mkdirSync(join(root, 'orgs', orgId), { recursive: true });
    },
  } as HostFsLayoutPort;
  return { layout, root };
}

function ctxOf(request: Request): BrixContext {
  return { req: { raw: request } } as BrixContext;
}

function rpcRequest(path: string, payload: unknown, headers: Record<string, string> = {}): Request {
  return new Request(`http://localhost${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: typeof payload === 'string' ? payload : JSON.stringify(payload),
  });
}

function hostOf() {
  const echo = tool('echo', {
    description: 'Echo text',
    input: {
      type: 'object',
      properties: { text: { type: 'string' } },
      required: ['text'],
    },
    sideEffect: 'read',
    execute: (input) => ({ echoed: (input as { text: string }).text }),
  });
  return new InMemoryMcpToolHost({ tools: [echo], skills: undefined });
}

describe('McpServerController', () => {
  test('authenticates bearer tokens strictly against the path org', async () => {
    const { layout, root } = tempLayout();
    try {
      const store = new ScopedTokenStore(layout);
      const issued = await store.issue({ orgId: 'org-1', agentId: 'agent-1' });
      const controller = new McpServerController(store, hostOf());
      const payload = { jsonrpc: '2.0', id: 1, method: 'ping' };

      const missing = await controller.rpc('org-1', ctxOf(rpcRequest('/api/mcp/org-1', payload)));
      expect(missing.status).toBe(401);
      expect(missing.headers.get('www-authenticate')).toBe('Bearer');

      const wrongOrg = await controller.rpc(
        'org-2',
        ctxOf(
          rpcRequest('/api/mcp/org-2', payload, {
            authorization: `Bearer ${issued.token}`,
          }),
        ),
      );
      expect(wrongOrg.status).toBe(401);

      const wrongType = await controller.rpc(
        'org-1',
        ctxOf(
          rpcRequest('/api/mcp/org-1', payload, {
            authorization: `Bearer ${issued.token}`,
            'content-type': 'text/plain',
          }),
        ),
      );
      expect(wrongType.status).toBe(415);

      const invalidJson = await controller.rpc(
        'org-1',
        ctxOf(
          rpcRequest('/api/mcp/org-1', '{bad', {
            authorization: `Bearer ${issued.token}`,
          }),
        ),
      );
      expect(invalidJson.status).toBe(400);
      const parseError = (await invalidJson.json()) as { error: { code: number } };
      expect(parseError.error.code).toBe(-32700);

      await store.revoke('org-1', issued.record.id);
      const revoked = await controller.rpc(
        'org-1',
        ctxOf(
          rpcRequest('/api/mcp/org-1', payload, {
            authorization: `Bearer ${issued.token}`,
          }),
        ),
      );
      expect(revoked.status).toBe(401);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test('keeps the Streamable HTTP GET event stream open and handles session close', async () => {
    const { layout, root } = tempLayout();
    try {
      const store = new ScopedTokenStore(layout);
      const issued = await store.issue({ orgId: 'org-1', agentId: 'agent-1' });
      const controller = new McpServerController(store, hostOf());
      const auth = { authorization: `Bearer ${issued.token}` };
      const abort = new AbortController();
      const response = await controller.stream(
        'org-1',
        ctxOf(
          new Request('http://localhost/api/mcp/org-1', {
            method: 'GET',
            headers: { accept: 'text/event-stream', ...auth },
            signal: abort.signal,
          }),
        ),
      );
      expect(response.status).toBe(200);
      expect(response.headers.get('content-type')).toContain('text/event-stream');
      const reader = response.body?.getReader();
      const first = await reader?.read();
      expect(new TextDecoder().decode(first?.value)).toContain(': connected');
      abort.abort();
      await reader?.cancel();
      const closed = await controller.closeSession(
        'org-1',
        ctxOf(new Request('http://localhost/api/mcp/org-1', { method: 'DELETE', headers: auth })),
      );
      expect(closed.status).toBe(204);
      const unauthorized = await controller.stream(
        'org-1',
        ctxOf(new Request('http://localhost/api/mcp/org-1', { method: 'GET' })),
      );
      expect(unauthorized.status).toBe(401);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test('relays form elicitation over the GET stream for interactive tool calls', async () => {
    const { layout, root } = tempLayout();
    try {
      const store = new ScopedTokenStore(layout);
      const issued = await store.issue({ orgId: 'org-1', agentId: 'agent-1' });
      const write = tool('ask_user', {
        description: 'Ask the human',
        input: {
          type: 'object',
          properties: { prompt: { type: 'string' } },
          required: ['prompt'],
        },
        sideEffect: 'read',
        interactive: true,
        execute: (_input, ctx) => {
          if (ctx.resume === undefined) {
            throw new AskUserInterrupt({ prompt: 'Pick one', source: 'ask_user' });
          }
          return 'answered';
        },
      });
      const host = new InMemoryMcpToolHost({ tools: [write] });
      const controller = new McpServerController(store, host);
      const auth = { authorization: `Bearer ${issued.token}` };
      const abort = new AbortController();
      const sse = await controller.stream(
        'org-1',
        ctxOf(
          new Request('http://localhost/api/mcp/org-1', {
            method: 'GET',
            headers: { accept: 'text/event-stream', ...auth },
            signal: abort.signal,
          }),
        ),
      );
      const reader = sse.body?.getReader();
      const decoder = new TextDecoder();
      let sseText = '';
      const readUntil = async (marker: string): Promise<void> => {
        while (!sseText.includes(marker)) {
          const chunk = await reader?.read();
          if (chunk?.value !== undefined) {
            sseText += decoder.decode(chunk.value);
          } else {
            break;
          }
        }
      };
      await readUntil(': connected');

      const init = await controller.rpc(
        'org-1',
        ctxOf(
          rpcRequest(
            '/api/mcp/org-1',
            {
              jsonrpc: '2.0',
              id: 1,
              method: 'initialize',
              params: {
                protocolVersion: '2025-06-18',
                capabilities: { elicitation: {} },
              },
            },
            auth,
          ),
        ),
      );
      expect(init.status).toBe(200);

      const pendingCall = controller.rpc(
        'org-1',
        ctxOf(
          rpcRequest(
            '/api/mcp/org-1',
            {
              jsonrpc: '2.0',
              id: 2,
              method: 'tools/call',
              params: { name: 'ask_user', arguments: { prompt: 'Pick one' } },
            },
            auth,
          ),
        ),
      );
      await readUntil('elicitation/create');
      const frame = sseText
        .split('\n\n')
        .map((part) => part.split('\n').find((line) => line.startsWith('data: ')))
        .filter((line): line is string => line !== undefined)
        .map(
          (line) =>
            JSON.parse(line.slice(6)) as {
              id?: string;
              method?: string;
            },
        )
        .find((message) => message.method === 'elicitation/create');
      expect(frame?.id).toBeDefined();
      const reply = await controller.rpc(
        'org-1',
        ctxOf(
          rpcRequest(
            '/api/mcp/org-1',
            {
              jsonrpc: '2.0',
              id: frame?.id,
              result: { action: 'accept', content: { answer: 'blue' } },
            },
            auth,
          ),
        ),
      );
      expect(reply.status).toBe(202);
      const call = await pendingCall;
      expect(call.status).toBe(200);
      const callBody = (await call.json()) as {
        result: { content?: Array<{ text: string }>; isError: boolean };
      };
      expect(callBody.result.isError).toBe(false);
      expect(callBody.result.content?.[0]?.text).toContain('answered');
      abort.abort();
      await reader?.cancel();
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test('serves JSON-RPC initialize, notifications, tool calls, and batches', async () => {
    const { layout, root } = tempLayout();
    try {
      const store = new ScopedTokenStore(layout);
      const issued = await store.issue({ orgId: 'org-1', agentId: 'agent-1' });
      const controller = new McpServerController(store, hostOf());
      const auth = { authorization: `Bearer ${issued.token}` };

      const init = await controller.rpc(
        'org-1',
        ctxOf(
          rpcRequest(
            '/api/mcp/org-1',
            {
              jsonrpc: '2.0',
              id: 1,
              method: 'initialize',
              params: { protocolVersion: '2026-07-28' },
            },
            auth,
          ),
        ),
      );
      expect(init.status).toBe(200);
      expect(init.headers.get('content-type')).toContain('application/json');
      const initBody = (await init.json()) as {
        jsonrpc: string;
        id: number;
        result: { protocolVersion: string };
      };
      expect(initBody.jsonrpc).toBe('2.0');
      expect(initBody.id).toBe(1);
      expect(initBody.result.protocolVersion).toBe('2026-07-28');

      const notification = await controller.rpc(
        'org-1',
        ctxOf(
          rpcRequest(
            '/api/mcp/org-1',
            { jsonrpc: '2.0', method: 'notifications/initialized' },
            auth,
          ),
        ),
      );
      expect(notification.status).toBe(202);
      expect(await notification.text()).toBe('');

      const call = await controller.rpc(
        'org-1',
        ctxOf(
          rpcRequest(
            '/api/mcp/org-1',
            {
              jsonrpc: '2.0',
              id: 2,
              method: 'tools/call',
              params: { name: 'echo', arguments: { text: 'hello' } },
            },
            auth,
          ),
        ),
      );
      expect(call.status).toBe(200);
      const callBody = (await call.json()) as {
        result: { structuredContent?: { echoed: string }; isError: boolean };
      };
      expect(callBody.result.isError).toBe(false);
      expect(callBody.result.structuredContent).toEqual({ echoed: 'hello' });

      const batch = await controller.rpc(
        'org-1',
        ctxOf(
          rpcRequest(
            '/api/mcp/org-1',
            [
              { jsonrpc: '2.0', id: 3, method: 'ping' },
              { jsonrpc: '2.0', id: 4, method: 'tools/list' },
            ],
            auth,
          ),
        ),
      );
      expect(batch.status).toBe(200);
      const batchBody = (await batch.json()) as Array<{ id: number }>;
      expect(batchBody.map((entry) => entry.id)).toEqual([3, 4]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe('McpTokenAdminController', () => {
  test('issues, lists, and revokes org MCP tokens', async () => {
    const { layout, root } = tempLayout();
    try {
      const store = new ScopedTokenStore(layout);
      const controller = new McpTokenAdminController(store);
      const principal: Principal = {
        kind: 'user',
        userId: 'user-1',
        orgId: 'org-1',
        capabilities: ['desk.read', 'desk.write'],
        isHostAdmin: false,
      };
      const body = IssueMcpTokenBodySchema.parse({
        agentId: 'agent-1',
        threadId: 'thread-1',
        label: 'ci',
        scopes: { allowTools: ['echo'] },
      });
      const issued = await controller.issue('org-1', principal, body);
      expect(issued.token.startsWith('hmt_')).toBe(true);
      expect(issued.record).toMatchObject({
        orgId: 'org-1',
        agentId: 'agent-1',
        threadId: 'thread-1',
        label: 'ci',
        scopes: { allowTools: ['echo'] },
      });
      const listed = await controller.list('org-1');
      expect(listed.tokens.map((entry) => entry.id)).toEqual([issued.record.id]);
      expect(await controller.revoke('org-1', issued.record.id)).toEqual({ ok: true });
      expect(await controller.revoke('org-1', 'missing')).toEqual({ ok: false });
      const after = await controller.list('org-1');
      expect(after.tokens[0]?.revokedAt).not.toBeNull();
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
