import { describe, expect, test } from 'bun:test';
import { RuntimeSnapshotSchema } from '@harnesys/contracts';
import { WSContext } from 'hono/ws';
import { BuildOrgExecutionSnapshotUseCase } from '../../application/fleet/build-org-execution-snapshot.use-case.ts';
import type { IngestRunEventUseCase } from '../../application/fleet/ingest-run-event.use-case.ts';
import type { NodeSnapshotAckPort } from '../../domain/fleet/node-snapshot-ack.port.ts';
import type { WorkflowScriptRunPort } from '../../domain/fleet/workflow-script-run.port.ts';
import { FleetHubAdapter } from './fleet-hub.adapter.ts';
import { MemoryHubNodes, NoopHubCommands, NoopHubEvents, NoopHubStore } from './fleet-hub.fakes.ts';
import type { SourceFrameDeps } from './fleet-worker.source-frames.ts';
import { handleFrame, type PeerConnection, type PeerLink } from './fleet-worker.ws-frames.ts';

interface FakeSocket {
  ws: WSContext;
  link: PeerLink;
  sent: string[];
  closedCalls: Array<{ code?: number; reason?: string }>;
  triggerClose(): void;
}

function createFakeSocket(hub: FleetHubAdapter): FakeSocket {
  const sent: string[] = [];
  const closedCalls: Array<{ code?: number; reason?: string }> = [];
  let linked: PeerConnection | null = null;
  let closed = false;
  let readyState: 1 | 3 = 1;

  const link: PeerLink = {
    get: () => linked,
    set: (value) => {
      linked = value;
    },
    isClosed: () => closed,
  };

  const triggerClose = (): void => {
    if (closed) {
      return;
    }
    closed = true;
    readyState = 3;
    const current = link.get();
    link.set(null);
    if (current !== null) {
      hub.detachPeer(current.orgId, current.nodeId, current.connectionId);
    }
  };

  const ws = new WSContext({
    send(payload) {
      if (typeof payload === 'string') {
        sent.push(payload);
      }
    },
    close(code, reason) {
      closedCalls.push({
        ...(code === undefined ? {} : { code }),
        ...(reason === undefined ? {} : { reason }),
      });
      readyState = 3;
    },
    get readyState() {
      return readyState;
    },
  });

  return { ws, link, sent, closedCalls, triggerClose };
}

function createDeps(nodes: MemoryHubNodes, hub: FleetHubAdapter) {
  const buildSnapshot = Object.create(
    BuildOrgExecutionSnapshotUseCase.prototype,
  ) as BuildOrgExecutionSnapshotUseCase;
  buildSnapshot.execute = async () => ({
    schemaVersion: 2,
    revision: 1,
    agents: [],
    sources: [],
    repositoryWorktrees: [],
    hosts: [],
    connections: [],
    providers: [],
    models: [],
    fileAccessRules: [],
    runtime: RuntimeSnapshotSchema.parse({}),
  });

  return {
    hub,
    fleetEvents: new NoopHubEvents(),
    nodes,
    ingest: {} as IngestRunEventUseCase,
    sourceFrames: {} as SourceFrameDeps,
    buildSnapshot,
    snapshotAcks: {} as NodeSnapshotAckPort,
    commands: new NoopHubCommands(),
    scriptRuns: {} as WorkflowScriptRunPort,
  };
}

function proxyResultFrame(requestId: string, bodyText: string): string {
  return JSON.stringify({
    kind: 'HTTP_PROXY_RESULT',
    requestId,
    result: {
      status: 200,
      body: Buffer.from(bodyText).toString('base64'),
      contentType: 'text/plain',
    },
  });
}

describe('fleet-worker.ws-frames', () => {
  test('reconnect race: socket 2 replaces socket 1 and survives delayed onClose of socket 1', async () => {
    const nodes = new MemoryHubNodes();
    nodes.add('org-1', 'worker-1', 'tok-1');
    const hub = new FleetHubAdapter(
      nodes,
      new NoopHubStore(),
      new NoopHubCommands(),
      new NoopHubEvents(),
    );
    const deps = createDeps(nodes, hub);
    const sock1 = createFakeSocket(hub);
    const sock2 = createFakeSocket(hub);
    const connect = JSON.stringify({
      kind: 'CONNECT',
      orgId: 'org-1',
      nodeId: 'worker-1',
      token: 'tok-1',
    });

    await handleFrame({ ...deps, ws: sock1.ws, link: sock1.link, data: connect });
    expect(hub.hasPeer('org-1', 'worker-1')).toBe(true);

    await handleFrame({ ...deps, ws: sock2.ws, link: sock2.link, data: connect });
    expect(sock1.closedCalls).toHaveLength(1);
    expect(hub.hasPeer('org-1', 'worker-1')).toBe(true);

    // Delayed onClose fires for superseded socket 1.
    sock1.triggerClose();
    expect(hub.hasPeer('org-1', 'worker-1')).toBe(true);

    // Commands continue routing to socket 2.
    await hub.routeCommand('org-1', 'worker-1', { type: 'NODE_RESUME' });
    const sock2Commands = sock2.sent.map((raw) => JSON.parse(raw) as { kind: string });
    expect(sock2Commands.some((frame) => frame.kind === 'COMMAND')).toBe(true);
  });

  test('spoofed HTTP_PROXY_RESULT from worker B is rejected and worker A resolves normally', async () => {
    const nodes = new MemoryHubNodes();
    nodes.add('org-1', 'worker-a', 'tok-a');
    nodes.add('org-1', 'worker-b', 'tok-b');
    const hub = new FleetHubAdapter(
      nodes,
      new NoopHubStore(),
      new NoopHubCommands(),
      new NoopHubEvents(),
    );
    const deps = createDeps(nodes, hub);
    const sockA = createFakeSocket(hub);
    const sockB = createFakeSocket(hub);

    await handleFrame({
      ...deps,
      ws: sockA.ws,
      link: sockA.link,
      data: JSON.stringify({ kind: 'CONNECT', orgId: 'org-1', nodeId: 'worker-a', token: 'tok-a' }),
    });
    await handleFrame({
      ...deps,
      ws: sockB.ws,
      link: sockB.link,
      data: JSON.stringify({ kind: 'CONNECT', orgId: 'org-1', nodeId: 'worker-b', token: 'tok-b' }),
    });

    const proxyPromise = hub.requestHttpProxy(
      'org-1',
      'worker-a',
      { method: 'GET', path: '/api/orgs/org-1/sources/src-1/worktrees' },
      5000,
    );
    const proxyCommand = sockA.sent
      .map((raw) => JSON.parse(raw) as { kind: string; command?: { requestId?: string } })
      .find((frame) => frame.kind === 'COMMAND');
    const requestId = proxyCommand?.command?.requestId ?? '';
    expect(requestId.length).toBeGreaterThan(0);

    // Worker B attempts to hijack Worker A's pending proxy requestId.
    await handleFrame({
      ...deps,
      ws: sockB.ws,
      link: sockB.link,
      data: proxyResultFrame(requestId, 'spoofed-by-b'),
    });

    // Worker A sends the genuine result and resolves the pending promise.
    await handleFrame({
      ...deps,
      ws: sockA.ws,
      link: sockA.link,
      data: proxyResultFrame(requestId, 'genuine-from-a'),
    });

    const result = await proxyPromise;
    expect(Buffer.from(result.body, 'base64').toString('utf8')).toBe('genuine-from-a');
  });

  test('same nodeId connected to two orgs keeps independent sockets and blocks cross-org proxy spoofing', async () => {
    const nodes = new MemoryHubNodes();
    nodes.add('org-a', 'shared-node', 'tok-org-a');
    nodes.add('org-b', 'shared-node', 'tok-org-b');
    const hub = new FleetHubAdapter(
      nodes,
      new NoopHubStore(),
      new NoopHubCommands(),
      new NoopHubEvents(),
    );
    const deps = createDeps(nodes, hub);
    const sockOrgA = createFakeSocket(hub);
    const sockOrgB = createFakeSocket(hub);

    await handleFrame({
      ...deps,
      ws: sockOrgA.ws,
      link: sockOrgA.link,
      data: JSON.stringify({
        kind: 'CONNECT',
        orgId: 'org-a',
        nodeId: 'shared-node',
        token: 'tok-org-a',
      }),
    });
    await handleFrame({
      ...deps,
      ws: sockOrgB.ws,
      link: sockOrgB.link,
      data: JSON.stringify({
        kind: 'CONNECT',
        orgId: 'org-b',
        nodeId: 'shared-node',
        token: 'tok-org-b',
      }),
    });

    expect(sockOrgA.closedCalls).toHaveLength(0);
    expect(sockOrgB.closedCalls).toHaveLength(0);
    expect(hub.hasPeer('org-a', 'shared-node')).toBe(true);
    expect(hub.hasPeer('org-b', 'shared-node')).toBe(true);

    const proxyPromise = hub.requestHttpProxy(
      'org-a',
      'shared-node',
      { method: 'GET', path: '/api/orgs/org-a/sources/src-1/worktrees' },
      5000,
    );
    const proxyCommand = sockOrgA.sent
      .map((raw) => JSON.parse(raw) as { kind: string; command?: { requestId?: string } })
      .find((frame) => frame.kind === 'COMMAND');
    const requestId = proxyCommand?.command?.requestId ?? '';
    expect(requestId.length).toBeGreaterThan(0);

    // Socket for org-b with the same nodeId cannot resolve org-a's proxy request.
    await handleFrame({
      ...deps,
      ws: sockOrgB.ws,
      link: sockOrgB.link,
      data: proxyResultFrame(requestId, 'wrong-org'),
    });

    await handleFrame({
      ...deps,
      ws: sockOrgA.ws,
      link: sockOrgA.link,
      data: proxyResultFrame(requestId, 'right-org'),
    });

    const result = await proxyPromise;
    expect(Buffer.from(result.body, 'base64').toString('utf8')).toBe('right-org');
  });
});
