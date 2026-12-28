import { expect, test } from 'bun:test';
import type { TaskEnvelope } from '@harnesys/contracts';
import {
  type FleetChangedListener,
  FleetEventsPort,
} from '../../domain/fleet/fleet-events.port.ts';
import { NodeCommandQueuePort } from '../../domain/fleet/node-command-queue.port.ts';
import type { NodeRecord } from '../../domain/fleet/node-repository.port.ts';
import { NodeRepository } from '../../domain/fleet/node-repository.port.ts';
import type { WorkerCommand } from '../../domain/fleet/worker-command.ts';
import { OrgMachineStore } from '../../domain/machine/org-machine-store.port.ts';
import { FleetHubAdapter } from './fleet-hub.adapter.ts';
import { acknowledgeQueuedRunPlace } from './run-place-queue.ts';

const ORG_ID = 'org-a';
const NODE_ID = 'node-a';
const RUN_ID = '11111111-1111-4111-8111-111111111111';
const THREAD_ID = '33333333-3333-4333-8333-333333333333';
const AGENT_ID = '44444444-4444-4444-8444-444444444444';

class NoopNodes extends NodeRepository {
  async insert(): Promise<void> {}
  async findById(): Promise<NodeRecord | null> {
    return null;
  }
  async findByName(): Promise<NodeRecord | null> {
    return null;
  }
  async findByTokenHash(): Promise<NodeRecord | null> {
    return null;
  }
  async list(): Promise<NodeRecord[]> {
    return [];
  }
  async updatePresence(): Promise<void> {}
  async setStatus(): Promise<void> {}
  async updateRoleAndToken(): Promise<void> {}
  async remove(): Promise<void> {}
  async readOrgName(): Promise<string | null> {
    return null;
  }
  async exportDbBytes(): Promise<Uint8Array> {
    return new Uint8Array();
  }
  async importDbBytes(): Promise<void> {}
}

class NoopStore extends OrgMachineStore {
  list() {
    return [];
  }
  upsert(): void {}
  remove(): void {}
  getActive(): string | null {
    return null;
  }
  setActive(): void {}
  get() {
    return undefined;
  }
}

class NoopEvents extends FleetEventsPort {
  subscribe(_listener: FleetChangedListener): () => void {
    return () => {};
  }
  emit(): void {}
}

class MemoryCommands extends NodeCommandQueuePort {
  private readonly rows = new Map<
    string,
    { nodeId: string; command: WorkerCommand; status: 'pending' | 'claimed' | 'done' }
  >();

  async enqueue(_orgId: string, nodeId: string, command: WorkerCommand): Promise<void> {
    this.rows.set(crypto.randomUUID(), { nodeId, command, status: 'pending' });
  }

  async list(
    _orgId: string,
    nodeId: string,
  ): Promise<Array<{ id: string; command: WorkerCommand }>> {
    return [...this.rows]
      .filter(([, row]) => row.nodeId === nodeId && row.status === 'pending')
      .map(([id, row]) => ({ id, command: row.command }));
  }

  async claim(_orgId: string, _nodeId: string, id: string): Promise<WorkerCommand | null> {
    const row = this.rows.get(id);
    if (row?.status !== 'pending') {
      return null;
    }
    row.status = 'claimed';
    return row.command;
  }

  async complete(_orgId: string, id: string): Promise<void> {
    const row = this.rows.get(id);
    if (row) {
      row.status = 'done';
    }
  }

  async release(_orgId: string, id: string): Promise<void> {
    const row = this.rows.get(id);
    if (row?.status === 'claimed') {
      row.status = 'pending';
    }
  }

  async remove(_orgId: string, id: string): Promise<void> {
    this.rows.delete(id);
  }

  async removeByRunPlace(
    _orgId: string,
    nodeId: string,
    runId: string,
    maxLeaseEpoch?: number,
  ): Promise<void> {
    for (const [id, row] of this.rows) {
      if (row.nodeId !== nodeId) {
        continue;
      }
      if (row.command.type !== 'RUN_PLACE' || row.command.envelope.runId !== runId) {
        continue;
      }
      if (maxLeaseEpoch !== undefined && row.command.envelope.leaseEpoch > maxLeaseEpoch) {
        continue;
      }
      this.rows.delete(id);
    }
  }

  async drain(): Promise<void> {
    throw new Error('not used');
  }
}

function placeOf(runId: string, leaseEpoch: number): WorkerCommand {
  const envelope: TaskEnvelope = {
    threadId: THREAD_ID,
    runId,
    agentId: AGENT_ID,
    secretNames: [],
    varNames: [],
    leaseEpoch,
    expiresAt: '2026-01-01T00:00:00.000Z',
    configRevision: 1,
    attachments: [],
  };
  return { type: 'RUN_PLACE', envelope };
}

test('a dropped socket keeps the queued placement and redelivers it until ack', async () => {
  const commands = new MemoryCommands();
  const hub = new FleetHubAdapter(new NoopNodes(), new NoopStore(), commands, new NoopEvents());
  await commands.enqueue(ORG_ID, NODE_ID, placeOf(RUN_ID, 1));

  hub.attachPeer(ORG_ID, NODE_ID, () => {
    throw new Error('socket closed');
  });
  await Bun.sleep(10);
  expect(await commands.list(ORG_ID, NODE_ID)).toHaveLength(1);

  const sent: string[] = [];
  hub.attachPeer(ORG_ID, NODE_ID, (payload) => {
    sent.push(payload);
  });
  await Bun.sleep(10);

  expect(sent).toHaveLength(1);
  expect(JSON.parse(sent[0] ?? '{}')).toMatchObject({
    kind: 'COMMAND',
    command: { type: 'RUN_PLACE' },
  });
  expect(await commands.list(ORG_ID, NODE_ID)).toHaveLength(1);

  await acknowledgeQueuedRunPlace(commands, {
    orgId: ORG_ID,
    nodeId: NODE_ID,
    runId: RUN_ID,
    leaseEpoch: 1,
  });
  expect(await commands.list(ORG_ID, NODE_ID)).toHaveLength(0);
});

test('a cancelled queued placement is not delivered on reconnect', async () => {
  const commands = new MemoryCommands();
  const hub = new FleetHubAdapter(new NoopNodes(), new NoopStore(), commands, new NoopEvents());
  await commands.enqueue(ORG_ID, NODE_ID, placeOf(RUN_ID, 1));
  await commands.removeByRunPlace(ORG_ID, NODE_ID, RUN_ID);

  const sent: string[] = [];
  hub.attachPeer(ORG_ID, NODE_ID, (payload) => {
    sent.push(payload);
  });
  await Bun.sleep(10);

  expect(sent).toEqual([]);
});

test('closePeer closes the worker socket and detaches the peer', async () => {
  const hub = new FleetHubAdapter(
    new NoopNodes(),
    new NoopStore(),
    new MemoryCommands(),
    new NoopEvents(),
  );
  let closed = 0;
  hub.attachPeer(
    ORG_ID,
    NODE_ID,
    () => {},
    () => {
      closed += 1;
    },
  );
  expect(hub.hasPeer(ORG_ID, NODE_ID)).toBe(true);
  hub.closePeer(ORG_ID, NODE_ID);
  expect(closed).toBe(1);
  expect(hub.hasPeer(ORG_ID, NODE_ID)).toBe(false);
});

test('a run place ack removes older epochs but not a newer queued placement', async () => {
  const commands = new MemoryCommands();
  await commands.enqueue(ORG_ID, NODE_ID, placeOf(RUN_ID, 1));
  await commands.enqueue(ORG_ID, NODE_ID, placeOf(RUN_ID, 3));

  await acknowledgeQueuedRunPlace(commands, {
    orgId: ORG_ID,
    nodeId: NODE_ID,
    runId: RUN_ID,
    leaseEpoch: 2,
  });

  const rows = await commands.list(ORG_ID, NODE_ID);
  expect(rows).toHaveLength(1);
  const command = rows[0]?.command;
  expect(command?.type === 'RUN_PLACE' && command.envelope.leaseEpoch).toBe(3);
});
