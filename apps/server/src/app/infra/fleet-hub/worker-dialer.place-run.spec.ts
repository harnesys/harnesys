import { expect, test } from 'bun:test';
import type { OrgNodeIdentity, TaskEnvelope } from '@harnesys/contracts';
import { PendingRunEventPort } from '../../domain/fleet/pending-run-event.port.ts';
import type { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import { RecordingLogger } from '../persistence/sqlite/persistence-session.fixture.ts';
import { mergeDeferredPlace, placeWorkerRun } from './worker-dialer.place-run.ts';
import type { DialerSession } from './worker-dialer.session.ts';
import type { WorkerSocket } from './worker-dialer.util.ts';

const RUN_ID = '11111111-1111-4111-8111-111111111111';
const OTHER_RUN_ID = '22222222-2222-4222-8222-222222222222';
const THREAD_ID = '33333333-3333-4333-8333-333333333333';
const AGENT_ID = '44444444-4444-4444-8444-444444444444';
const IDENTITY: OrgNodeIdentity = {
  orgId: 'org-a',
  nodeId: '55555555-5555-4555-8555-555555555555',
  nodeName: 'worker-a',
  role: 'worker',
  relayUrl: 'http://relay.test',
  token: 'token',
  ticketKey: 'ticket',
};

class StubPendingEvents extends PendingRunEventPort {
  async insert(): Promise<void> {}
  async listPending(): Promise<[]> {
    return [];
  }
  async claimForDelivery(): Promise<[]> {
    return [];
  }
  async ackThrough(): Promise<number> {
    return 0;
  }
  async listAllPending(): Promise<[]> {
    return [];
  }
  async deleteRun(): Promise<void> {}
}

function envelopeOf(runId: string, leaseEpoch: number): TaskEnvelope {
  return {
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
}

function sessionOf(sent: string[], snapshotReady: boolean): DialerSession {
  const socket: WorkerSocket = {
    readyState: 1,
    send: (data) => {
      sent.push(data);
    },
    close: () => {},
    onopen: null,
    onmessage: null,
    onclose: null,
    onerror: null,
  };
  return {
    identity: IDENTITY,
    socket,
    pingTimer: null,
    reconnectTimer: null,
    backoffMs: 1_000,
    stopped: false,
    snapshotReady,
    pendingPlaces: [],
  };
}

const pendingEvents = new StubPendingEvents();
const layout = {} as HostFsLayoutPort;

test('RUN_PLACE is acknowledged only after the worker accepts the placement', async () => {
  const sent: string[] = [];
  const session = sessionOf(sent, true);

  await placeWorkerRun({
    session,
    envelope: envelopeOf(RUN_ID, 1),
    log: new RecordingLogger(),
    workExecutor: { place: () => Promise.resolve() },
    pendingEvents,
    layout,
  });

  expect(sent.map((payload) => JSON.parse(payload))).toEqual([
    { kind: 'RUN_PLACE_ACK', runId: RUN_ID, leaseEpoch: 1 },
  ]);
});

test('a failed acceptance leaves the queued RUN_PLACE unacknowledged', async () => {
  const sent: string[] = [];
  const session = sessionOf(sent, true);

  await expect(
    placeWorkerRun({
      session,
      envelope: envelopeOf(RUN_ID, 1),
      log: new RecordingLogger(),
      workExecutor: {
        place: () => Promise.reject(new Error('snapshot missing')),
      },
      pendingEvents,
      layout,
    }),
  ).rejects.toThrow('snapshot missing');

  expect(sent).toEqual([]);
});

test('a stale deferred place cannot overwrite a newer lease epoch', () => {
  const newer = envelopeOf(RUN_ID, 2);
  const stale = envelopeOf(RUN_ID, 1);

  expect(mergeDeferredPlace([newer], stale)).toEqual([newer]);
  expect(mergeDeferredPlace([stale], newer)).toEqual([newer]);
  expect(mergeDeferredPlace([], stale)).toEqual([stale]);
  expect(mergeDeferredPlace([stale], envelopeOf(OTHER_RUN_ID, 1))).toEqual([
    stale,
    envelopeOf(OTHER_RUN_ID, 1),
  ]);
});

test('deferred placements wait for the snapshot and are not acknowledged early', async () => {
  const sent: string[] = [];
  const session = sessionOf(sent, false);

  await placeWorkerRun({
    session,
    envelope: envelopeOf(RUN_ID, 1),
    log: new RecordingLogger(),
    workExecutor: { place: () => Promise.resolve() },
    pendingEvents,
    layout,
  });

  expect(sent).toEqual([]);
  expect(session.pendingPlaces).toEqual([envelopeOf(RUN_ID, 1)]);
});
