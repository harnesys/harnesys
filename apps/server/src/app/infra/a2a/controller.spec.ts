import { describe, expect, test } from 'bun:test';
import { A2AController } from '../../api/rest/a2a.controller.ts';
import { completedEvents, FakeBackend, taskRecord, tempLayout } from './a2a.spec-fixtures.ts';
import { A2AExecutor } from './executor.ts';
import { A2ATaskStore } from './task-store.ts';
import { A2ATokenStore } from './token-store.ts';
import { A2ATokenVerifier } from './token-verifier.ts';

function contextWithRequest(request: Request): never {
  return { req: { raw: request } } as never;
}

describe('A2A controller auth and routes', () => {
  test('fails closed without bearer and routes authenticated RPC and card', async () => {
    const { layout, cleanup } = tempLayout();
    try {
      const store = new A2ATokenStore(layout);
      const verifier = new A2ATokenVerifier(store);
      const issued = await store.issue({
        orgId: 'org-1',
        agentId: 'agent-1',
        subjectUserId: 'user-1',
      });
      const backend = new FakeBackend();
      const executor = new A2AExecutor(backend, new A2ATaskStore());
      const controller = new A2AController(verifier, executor);

      const unauthorized = await controller.rpc(
        'org-1',
        'agent-1',
        contextWithRequest(
          new Request('http://example.test/api/a2a/org-1/agents/agent-1', {
            method: 'POST',
            body: JSON.stringify({
              jsonrpc: '2.0',
              id: 1,
              method: 'GetTask',
              params: { id: 'x' },
            }),
          }),
        ),
      );
      expect(unauthorized.status).toBe(401);

      const unauthorizedCard = await controller.agentCard(
        'org-1',
        'agent-1',
        contextWithRequest(
          new Request(
            'http://example.test/api/a2a/org-1/agents/agent-1/.well-known/agent-card.json',
          ),
        ),
      );
      expect(unauthorizedCard.status).toBe(401);

      backend.nextEvents.push(completedEvents('ok'));
      const authorized = await controller.rpc(
        'org-1',
        'agent-1',
        contextWithRequest(
          new Request('http://example.test/api/a2a/org-1/agents/agent-1', {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${issued.token}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              jsonrpc: '2.0',
              id: 1,
              method: 'SendMessage',
              params: {
                message: { role: 'ROLE_USER', parts: [{ text: 'hi' }] },
              },
            }),
          }),
        ),
      );
      expect(authorized.status).toBe(200);
      const body = (await authorized.json()) as {
        result: { task: { status: { state: string } } };
      };
      expect(body.result.task.status.state).toBe('TASK_STATE_COMPLETED');

      const card = await controller.agentCard(
        'org-1',
        'agent-1',
        contextWithRequest(
          new Request(
            'http://example.test/api/a2a/org-1/agents/agent-1/.well-known/agent-card.json',
            { headers: { Authorization: `Bearer ${issued.token}` } },
          ),
        ),
      );
      expect(card.status).toBe(200);
      const cardBody = (await card.json()) as {
        supportedInterfaces: Array<{
          url: string;
          protocolBinding: string;
          protocolVersion: string;
        }>;
      };
      expect(cardBody.supportedInterfaces[0]).toEqual({
        url: 'http://example.test/api/a2a/org-1/agents/agent-1',
        protocolBinding: 'JSONRPC',
        protocolVersion: '1.0',
      });
    } finally {
      cleanup();
    }
  });

  test('returns JSON-RPC parse errors for malformed bodies', async () => {
    const { layout, cleanup } = tempLayout();
    try {
      const store = new A2ATokenStore(layout);
      const verifier = new A2ATokenVerifier(store);
      const issued = await store.issue({
        orgId: 'org-1',
        agentId: 'agent-1',
        subjectUserId: 'user-1',
      });
      const controller = new A2AController(
        verifier,
        new A2AExecutor(new FakeBackend(), new A2ATaskStore()),
      );
      const response = await controller.rpc(
        'org-1',
        'agent-1',
        contextWithRequest(
          new Request('http://example.test/api/a2a/org-1/agents/agent-1', {
            method: 'POST',
            headers: { Authorization: `Bearer ${issued.token}` },
            body: '{not json',
          }),
        ),
      );
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({ error: { code: -32700 } });
    } finally {
      cleanup();
    }
  });

  test('frames SubscribeToTask snapshots as JSON-RPC SSE and enforces method capabilities', async () => {
    const { layout, cleanup } = tempLayout();
    try {
      const store = new A2ATokenStore(layout);
      const verifier = new A2ATokenVerifier(store);
      const issued = await store.issue({
        orgId: 'org-1',
        agentId: 'agent-1',
        subjectUserId: 'user-1',
      });
      const readOnly = await store.issue({
        orgId: 'org-1',
        agentId: 'agent-1',
        subjectUserId: 'user-1',
        capabilities: ['desk.read'],
      });
      const tasks = new A2ATaskStore();
      const executor = new A2AExecutor(new FakeBackend(), tasks);
      const controller = new A2AController(verifier, executor);
      tasks.create(taskRecord({ id: 'task-sse', state: 'TASK_STATE_COMPLETED' }));

      const sse = await controller.rpc(
        'org-1',
        'agent-1',
        contextWithRequest(
          new Request('http://example.test/api/a2a/org-1/agents/agent-1', {
            method: 'POST',
            headers: { Authorization: `Bearer ${issued.token}` },
            body: JSON.stringify({
              jsonrpc: '2.0',
              id: 7,
              method: 'SubscribeToTask',
              params: { id: 'task-sse' },
            }),
          }),
        ),
      );
      expect(sse.status).toBe(200);
      expect(sse.headers.get('Content-Type')).toContain('text/event-stream');
      const text = await sse.text();
      const frames = text
        .split('\n\n')
        .filter((frame) => frame.startsWith('data: '))
        .map((frame) => JSON.parse(frame.slice('data: '.length)) as unknown);
      expect(frames).toHaveLength(1);
      expect(frames[0]).toMatchObject({
        jsonrpc: '2.0',
        id: 7,
        result: { task: { id: 'task-sse', status: { state: 'TASK_STATE_COMPLETED' } } },
      });

      const missing = await controller.rpc(
        'org-1',
        'agent-1',
        contextWithRequest(
          new Request('http://example.test/api/a2a/org-1/agents/agent-1', {
            method: 'POST',
            headers: { Authorization: `Bearer ${issued.token}` },
            body: JSON.stringify({
              jsonrpc: '2.0',
              id: 8,
              method: 'SubscribeToTask',
              params: { id: 'missing' },
            }),
          }),
        ),
      );
      expect(await missing.json()).toMatchObject({
        id: 8,
        error: { code: -32001, data: [{ reason: 'TASK_NOT_FOUND' }] },
      });

      const forbidden = await controller.rpc(
        'org-1',
        'agent-1',
        contextWithRequest(
          new Request('http://example.test/api/a2a/org-1/agents/agent-1', {
            method: 'POST',
            headers: { Authorization: `Bearer ${readOnly.token}` },
            body: JSON.stringify({
              jsonrpc: '2.0',
              id: 9,
              method: 'tasks/resubscribe',
              params: { id: 'task-sse' },
            }),
          }),
        ),
      );
      expect(forbidden.status).toBe(403);

      const readAllowed = await controller.rpc(
        'org-1',
        'agent-1',
        contextWithRequest(
          new Request('http://example.test/api/a2a/org-1/agents/agent-1', {
            method: 'POST',
            headers: { Authorization: `Bearer ${readOnly.token}` },
            body: JSON.stringify({
              jsonrpc: '2.0',
              id: 10,
              method: 'GetExtendedAgentCard',
              params: {},
            }),
          }),
        ),
      );
      expect(readAllowed.status).toBe(200);
      const cardBody = (await readAllowed.json()) as {
        result: { name: string; supportedInterfaces: Array<{ url: string }> };
      };
      expect(cardBody.result.name).toBe('Researcher');
      expect(cardBody.result.supportedInterfaces[0]?.url).toBe(
        'http://example.test/api/a2a/org-1/agents/agent-1',
      );
    } finally {
      cleanup();
    }
  });
});
