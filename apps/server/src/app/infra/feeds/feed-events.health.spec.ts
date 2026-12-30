import { describe, expect, test } from 'bun:test';
import type { HostConnectionState, NodeStatus } from '@harnesys/contracts';
import type {
  PublishFeedEntryRequest,
  PublishFeedEntryUseCase,
} from '../../application/feeds/publish-feed-entry.use-case.ts';
import type { NodeRecord, NodeRepository } from '../../domain/fleet/node-repository.port.ts';
import type {
  HostConnectionRecord,
  HostConnectionRepositoryPort,
} from '../../domain/host/host-connection-repository.port.ts';
import { HealthFeedEventsPublisher } from './feed-events.health.ts';

function hostRecord(state: HostConnectionState, checkedAt = '2026-12-19T00:00:00.000Z') {
  return {
    id: 'host-1',
    orgId: 'org-1',
    name: 'Build host',
    description: '',
    transport: {
      kind: 'ssh',
      host: 'build.internal',
      port: 22,
      username: 'deploy',
      auth: { method: 'agent' },
      keepAliveSec: 15,
    },
    hostKeys: [],
    nodeId: null,
    fleet: null,
    facts: null,
    status:
      state === 'error'
        ? {
            state,
            code: 'UNREACHABLE',
            message: 'Connection refused',
            checkedAt,
          }
        : { state, checkedAt },
    createdAt: '2026-12-19T00:00:00.000Z',
    updatedAt: checkedAt,
  } satisfies HostConnectionRecord;
}

function nodeRecord(status: NodeStatus, lastSeenAt = '2026-12-19T00:00:00.000Z') {
  return {
    id: 'node-1',
    name: 'Worker one',
    role: 'worker',
    tokenHash: null,
    lastSeenAt,
    status,
    enrolledAt: '2026-12-18T00:00:00.000Z',
    diskFreeBytes: null,
    diskTotalBytes: null,
    dockerAvailable: null,
    osSandboxAvailable: null,
  } satisfies NodeRecord;
}

function recordingPublisher(): {
  requests: PublishFeedEntryRequest[];
  publisher: PublishFeedEntryUseCase;
} {
  const requests: PublishFeedEntryRequest[] = [];
  const publisher: PublishFeedEntryUseCase = {
    execute: async (request: PublishFeedEntryRequest) => {
      requests.push(request);
      return { entryId: 'entry-1', created: true, deliveredFeedIds: [] };
    },
  } as never;
  return { requests, publisher };
}

function repositories(
  hosts: HostConnectionRecord[],
  nodes: NodeRecord[],
): {
  hostRepo: HostConnectionRepositoryPort;
  nodeRepo: NodeRepository;
} {
  return {
    hostRepo: {
      list: async () => hosts,
    } as never,
    nodeRepo: {
      list: async () => nodes,
    } as never,
  };
}

describe('HealthFeedEventsPublisher', () => {
  test('publishes host state transitions once and ignores connecting noise', async () => {
    const hosts = [hostRecord('idle')];
    const { hostRepo, nodeRepo } = repositories(hosts, []);
    const { requests, publisher } = recordingPublisher();
    const feedPublisher = new HealthFeedEventsPublisher(publisher, hostRepo, nodeRepo);
    await feedPublisher.initialize(['org-1']);
    expect(requests).toEqual([]);

    hosts[0] = hostRecord('connecting', '2026-12-19T00:01:00.000Z');
    await feedPublisher.handleHostsChanged('org-1');
    expect(requests).toEqual([]);

    hosts[0] = hostRecord('connected', '2026-12-19T00:02:00.000Z');
    await feedPublisher.handleHostsChanged('org-1');
    await feedPublisher.handleHostsChanged('org-1');
    expect(requests).toHaveLength(1);
    expect(requests[0]).toMatchObject({
      eventType: 'system.host_status_changed',
      severity: 'success',
      title: 'Host connected: Build host',
      body: 'Build host (build.internal) is connected.',
      tags: ['host', 'host:host-1', 'connected'],
      occurredAt: '2026-12-19T00:02:00.000Z',
      dedupeKey: 'health:host:host-1:connected:2026-12-19T00:02:00.000Z',
    });

    hosts[0] = hostRecord('error', '2026-12-19T00:03:00.000Z');
    await feedPublisher.handleHostsChanged('org-1');
    expect(requests).toHaveLength(2);
    expect(requests[1]).toMatchObject({
      eventType: 'system.host_status_changed',
      severity: 'error',
      title: 'Host connection error: Build host',
      body: 'Connection refused',
      tags: ['host', 'host:host-1', 'error'],
    });
  });

  test('publishes fleet node availability changes with status severity and dedupe', async () => {
    const nodes = [nodeRecord('online')];
    const { hostRepo, nodeRepo } = repositories([], nodes);
    const { requests, publisher } = recordingPublisher();
    const feedPublisher = new HealthFeedEventsPublisher(publisher, hostRepo, nodeRepo);
    await feedPublisher.initialize(['org-1']);
    expect(requests).toEqual([]);

    nodes[0] = nodeRecord('offline', '2026-12-19T00:00:00.000Z');
    await feedPublisher.handleFleetChanged('org-1');
    await feedPublisher.handleFleetChanged('org-1');
    expect(requests).toHaveLength(1);
    expect(requests[0]).toMatchObject({
      eventType: 'system.node_status_changed',
      severity: 'error',
      title: 'Fleet node offline: Worker one',
      body: 'Worker one (worker) is offline.',
      tags: ['node', 'node:node-1', 'offline'],
      dedupeKey: 'health:node:node-1:offline:2026-12-19T00:00:00.000Z',
    });

    nodes[0] = nodeRecord('online', '2026-12-19T00:04:00.000Z');
    await feedPublisher.handleFleetChanged('org-1');
    expect(requests).toHaveLength(2);
    expect(requests[1]).toMatchObject({
      eventType: 'system.node_status_changed',
      severity: 'success',
      title: 'Fleet node online: Worker one',
      occurredAt: '2026-12-19T00:04:00.000Z',
      dedupeKey: 'health:node:node-1:online:2026-12-19T00:04:00.000Z',
    });
  });
});
