import type { Logger } from '@harnesys/brix';
import type { TaskEnvelope } from '@harnesys/contracts';
import type { SessionEvent } from 'harnesys';
import { PendingRunEventPort } from '../../domain/fleet/pending-run-event.port.ts';
import { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import type { PlaceRunInput } from './work-executor.compose.ts';
import type { DialerSession } from './worker-dialer.session.ts';
import { fetchRunAttachments, persistRunEventBatch } from './worker-dialer.sync.ts';

export interface PlaceWorker {
  place(input: PlaceRunInput): Promise<void>;
}

export async function placeWorkerRun(input: {
  session: DialerSession;
  envelope: TaskEnvelope;
  log: Logger;
  workExecutor: PlaceWorker;
  pendingEvents: PendingRunEventPort;
  layout: HostFsLayoutPort;
}): Promise<void> {
  if (!input.session.snapshotReady) {
    input.session.pendingPlaces = mergeDeferredPlace(input.session.pendingPlaces, input.envelope);
    input.log.info(
      { orgId: input.session.identity.orgId, runId: input.envelope.runId },
      'RUN_PLACE deferred until snapshot accepted',
    );
    return;
  }
  input.log.info(
    { orgId: input.session.identity.orgId, runId: input.envelope.runId },
    'received RUN_PLACE',
  );
  await input.workExecutor.place(buildPlaceInput(input, input.envelope));
  sendRunPlaceAck(input.session, input.envelope);
}

export async function flushDeferredPlaces(input: {
  session: DialerSession;
  log: Logger;
  workExecutor: PlaceWorker;
  pendingEvents: PendingRunEventPort;
  layout: HostFsLayoutPort;
}): Promise<void> {
  if (!input.session.snapshotReady || input.session.pendingPlaces.length === 0) {
    return;
  }
  const queued = input.session.pendingPlaces;
  input.session.pendingPlaces = [];
  for (const envelope of queued) {
    input.log.info(
      { orgId: input.session.identity.orgId, runId: envelope.runId },
      'flushing deferred RUN_PLACE',
    );
    await input.workExecutor.place(buildPlaceInput(input, envelope));
    sendRunPlaceAck(input.session, envelope);
  }
}

export function mergeDeferredPlace(
  pending: TaskEnvelope[],
  envelope: TaskEnvelope,
): TaskEnvelope[] {
  const existing = pending.find((item) => item.runId === envelope.runId);
  if (existing !== undefined && existing.leaseEpoch > envelope.leaseEpoch) {
    return pending;
  }
  return [...pending.filter((item) => item.runId !== envelope.runId), envelope];
}

function sendRunPlaceAck(session: DialerSession, envelope: TaskEnvelope): void {
  try {
    session.socket?.send(
      JSON.stringify({
        kind: 'RUN_PLACE_ACK',
        runId: envelope.runId,
        leaseEpoch: envelope.leaseEpoch,
      }),
    );
  } catch {
    // the relay redelivers the queued command after reconnect
  }
}

function buildPlaceInput(
  input: {
    session: DialerSession;
    pendingEvents: PendingRunEventPort;
    layout: HostFsLayoutPort;
  },
  envelope: TaskEnvelope,
): PlaceRunInput {
  return {
    identity: input.session.identity,
    envelope,
    sendFrame: (payload) => {
      try {
        input.session.socket?.send(payload);
      } catch {
        // ignore
      }
    },
    persistEvents: (events: SessionEvent[]) => {
      void persistRunEventBatch({
        pending: input.pendingEvents,
        orgId: input.session.identity.orgId,
        runId: envelope.runId,
        leaseEpoch: envelope.leaseEpoch,
        attribution: envelope.attribution ?? null,
        events,
      });
    },
    fetchAttachments: (metas) =>
      fetchRunAttachments({
        identity: input.session.identity,
        threadId: envelope.threadId,
        runId: envelope.runId,
        metas,
        layout: input.layout,
      }),
  };
}
