import type { HostConnectionState, NodeStatus } from '@harnesys/contracts';
import type { PublishFeedEntryUseCase } from '../../application/feeds/publish-feed-entry.use-case.ts';
import type { NodeRecord, NodeRepository } from '../../domain/fleet/node-repository.port.ts';
import type {
  HostConnectionRecord,
  HostConnectionRepositoryPort,
} from '../../domain/host/host-connection-repository.port.ts';
import { clip, type FieldEntry } from './feed-events.helpers.ts';

export class HealthFeedEventsPublisher {
  private readonly hostStates = new Map<string, Map<string, HostConnectionState>>();
  private readonly nodeStates = new Map<string, Map<string, NodeStatus>>();
  private readonly chains = new Map<string, Promise<void>>();

  constructor(
    private readonly publisher: PublishFeedEntryUseCase,
    private readonly hosts: HostConnectionRepositoryPort,
    private readonly nodes: NodeRepository,
  ) {}

  async initialize(orgIds: readonly string[]): Promise<void> {
    const pending: Promise<void>[] = [];
    for (const orgId of orgIds) {
      pending.push(this.enqueue(`hosts:${orgId}`, () => this.runHosts(orgId, false)));
      pending.push(this.enqueue(`nodes:${orgId}`, () => this.runNodes(orgId, false)));
    }
    await Promise.all(pending);
  }

  handleHostsChanged(orgId: string): Promise<void> {
    return this.enqueue(`hosts:${orgId}`, () => this.runHosts(orgId, true));
  }

  handleFleetChanged(orgId: string): Promise<void> {
    return this.enqueue(`nodes:${orgId}`, () => this.runNodes(orgId, true));
  }

  private enqueue(key: string, task: () => Promise<void>): Promise<void> {
    const previous = this.chains.get(key) ?? Promise.resolve();
    const next = previous.then(task);
    const tail = next.catch(() => undefined);
    this.chains.set(key, tail);
    void tail.then(() => {
      if (this.chains.get(key) === tail) {
        this.chains.delete(key);
      }
    });
    return next;
  }

  private async runHosts(orgId: string, publishChanges: boolean): Promise<void> {
    const records = await this.hosts.list(orgId);
    const previous = this.hostStates.get(orgId) ?? new Map<string, HostConnectionState>();
    const next = new Map<string, HostConnectionState>();
    for (const record of records) {
      next.set(record.id, record.status.state);
    }
    this.hostStates.set(orgId, next);
    if (!publishChanges) {
      return;
    }
    for (const record of records) {
      const state = record.status.state;
      if (state === 'connecting') {
        continue;
      }
      const old = previous.get(record.id) ?? 'idle';
      if (old === state) {
        continue;
      }
      await this.publishHost(orgId, record);
    }
  }

  private async runNodes(orgId: string, publishChanges: boolean): Promise<void> {
    const records = await this.nodes.list(orgId);
    const previous = this.nodeStates.get(orgId) ?? new Map<string, NodeStatus>();
    const next = new Map<string, NodeStatus>();
    for (const record of records) {
      next.set(record.id, record.status);
    }
    this.nodeStates.set(orgId, next);
    if (!publishChanges) {
      return;
    }
    for (const record of records) {
      const old = previous.get(record.id) ?? 'offline';
      if (old === record.status) {
        continue;
      }
      await this.publishNode(orgId, record);
    }
  }

  private async publishHost(orgId: string, record: HostConnectionRecord): Promise<void> {
    const status = record.status;
    const state = status.state;
    const fields: FieldEntry[] = [
      { label: 'Host', value: clip(record.name) },
      { label: 'Address', value: clip(record.transport.host) },
      { label: 'State', value: clip(state) },
    ];
    if (status.code !== undefined) {
      fields.push({ label: 'Code', value: clip(status.code) });
    }
    if (status.checkedAt !== undefined) {
      fields.push({ label: 'Checked', value: clip(status.checkedAt) });
    }
    await this.publisher.execute({
      orgId,
      actorId: null,
      actorKind: 'system',
      actorLabel: 'System health',
      eventType: 'system.host_status_changed',
      title: `${hostStatusTitle(state)}: ${clip(record.name, 100)}`,
      body: status.message ?? `${record.name} (${record.transport.host}) is ${state}.`,
      blocks: [{ type: 'fields', fields }],
      severity: hostStatusSeverity(state),
      tags: ['host', `host:${record.id}`, state],
      refs: {},
      occurredAt: status.checkedAt ?? record.updatedAt,
      dedupeKey: `health:host:${record.id}:${state}:${status.checkedAt ?? record.updatedAt}`,
    });
  }

  private async publishNode(orgId: string, record: NodeRecord): Promise<void> {
    const fields: FieldEntry[] = [
      { label: 'Node', value: clip(record.name) },
      { label: 'Role', value: clip(record.role) },
      { label: 'Status', value: clip(record.status) },
    ];
    if (record.lastSeenAt !== null) {
      fields.push({ label: 'Last seen', value: clip(record.lastSeenAt) });
    }
    const now = new Date().toISOString();
    await this.publisher.execute({
      orgId,
      actorId: null,
      actorKind: 'system',
      actorLabel: 'System health',
      eventType: 'system.node_status_changed',
      title: `Fleet node ${record.status}: ${clip(record.name, 100)}`,
      body: `${record.name} (${record.role}) is ${record.status}.`,
      blocks: [{ type: 'fields', fields }],
      severity: nodeStatusSeverity(record.status),
      tags: ['node', `node:${record.id}`, record.status],
      refs: {},
      occurredAt: record.status === 'offline' ? now : (record.lastSeenAt ?? now),
      dedupeKey: `health:node:${record.id}:${record.status}:${record.lastSeenAt ?? ''}`,
    });
  }
}

function hostStatusTitle(state: HostConnectionState): string {
  if (state === 'error') {
    return 'Host connection error';
  }
  return `Host ${state}`;
}

function hostStatusSeverity(state: HostConnectionState): 'info' | 'success' | 'error' {
  if (state === 'connected') {
    return 'success';
  }
  if (state === 'error') {
    return 'error';
  }
  return 'info';
}

function nodeStatusSeverity(status: NodeStatus): 'success' | 'warning' | 'error' {
  if (status === 'online') {
    return 'success';
  }
  if (status === 'draining') {
    return 'warning';
  }
  return 'error';
}
