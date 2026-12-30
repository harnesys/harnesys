import { SnapshotAckFrameSchema } from '@harnesys/contracts';
import type { WSContext } from 'hono/ws';
import type { BuildOrgExecutionSnapshotUseCase } from '../../application/fleet/build-org-execution-snapshot.use-case.ts';
import { hashNodeToken } from '../../application/fleet/hash-node-token.ts';
import type { IngestRunEventUseCase } from '../../application/fleet/ingest-run-event.use-case.ts';
import type { FleetEventsPort } from '../../domain/fleet/fleet-events.port.ts';
import type { FleetHubPort } from '../../domain/fleet/fleet-hub.port.ts';
import type { NodeCommandQueuePort } from '../../domain/fleet/node-command-queue.port.ts';
import type { NodeRepository } from '../../domain/fleet/node-repository.port.ts';
import type { NodeSnapshotAckPort } from '../../domain/fleet/node-snapshot-ack.port.ts';
import type { WorkflowScriptRunPort } from '../../domain/fleet/workflow-script-run.port.ts';
import {
  handleSourceMaterialization,
  handleSourceOperationAck,
  handleSourceOperationHeartbeat,
  handleSourceSwitchBranch,
  handleSourceWorktree,
  type SourceFrameDeps,
} from './fleet-worker.source-frames.ts';
import {
  handleWorkflowScriptRunEvent,
  isWorkflowScriptEventFrame,
} from './fleet-worker.workflow-script-frames.ts';
import {
  readDockerAvailable,
  readOsSandboxAvailable,
  readProxyResult,
} from './fleet-worker.ws-readers.ts';
import { acknowledgeQueuedRunPlace, readRunPlaceAck } from './run-place-queue.ts';

export interface PeerConnection {
  orgId: string;
  nodeId: string;
  connectionId: string;
}

export interface FrameLink {
  get(): { orgId: string; nodeId: string } | null;
}

export interface PeerLink {
  get(): PeerConnection | null;
  set(value: PeerConnection | null): void;
  isClosed?(): boolean;
}

interface FrameHandlers {
  hub: FleetHubPort;
  fleetEvents: FleetEventsPort;
  nodes: NodeRepository;
  ingest: IngestRunEventUseCase;
  sourceFrames: SourceFrameDeps;
  buildSnapshot: BuildOrgExecutionSnapshotUseCase;
  snapshotAcks: NodeSnapshotAckPort;
  commands: NodeCommandQueuePort;
  scriptRuns: WorkflowScriptRunPort;
}

interface HandleFrameInput extends FrameHandlers {
  data: unknown;
  ws: WSContext;
  link: PeerLink;
}

export async function handleFrame(input: HandleFrameInput): Promise<void> {
  const { data, ws, link } = input;
  if (typeof data !== 'string') {
    return;
  }
  let frame: Record<string, unknown>;
  try {
    frame = JSON.parse(data) as Record<string, unknown>;
  } catch {
    return;
  }
  if (frame.kind === 'CONNECT') {
    try {
      await handleConnect(frame, ws, link, input);
    } catch {
      ws.close(1011, 'connect failed');
    }
    return;
  }
  if (frame.kind === 'SNAPSHOT_ACK') {
    await handleSnapshotAck(frame, ws, link, input.snapshotAcks, input.fleetEvents);
    return;
  }
  if (frame.kind === 'PING') {
    void handlePing(ws, link, input.hub).catch(() => ws.close(1011, 'ping failed'));
    return;
  }
  if (frame.kind === 'HTTP_PROXY_RESULT') {
    handleProxyResult(frame, ws, link, input.hub);
    return;
  }
  if (frame.kind === 'RUN_PLACE_ACK') {
    handleRunPlaceAck(frame, ws, link, input.commands);
    return;
  }
  if (frame.kind === 'RUN_EVENT') {
    if (isWorkflowScriptEventFrame(frame)) {
      void handleWorkflowScriptRunEvent(frame, ws, link, input.scriptRuns).catch(() =>
        ws.close(1011, 'workflow script event failed'),
      );
      return;
    }
    void handleRunEvent(frame, ws, link, input.ingest).catch(() =>
      ws.close(1011, 'run event failed'),
    );
    return;
  }
  handleSourceFrame(frame, ws, link, input.sourceFrames);
}

function handleRunPlaceAck(
  frame: Record<string, unknown>,
  ws: WSContext,
  link: PeerLink,
  commands: NodeCommandQueuePort,
): void {
  const ack = readRunPlaceAck(frame);
  const current = link.get();
  if (ack === null || current === null) {
    return;
  }
  void acknowledgeQueuedRunPlace(commands, {
    orgId: current.orgId,
    nodeId: current.nodeId,
    ...ack,
  }).catch(() => ws.close(1011, 'run place ack failed'));
}

function handleSourceFrame(
  frame: Record<string, unknown>,
  ws: WSContext,
  link: PeerLink,
  sourceFrames: SourceFrameDeps,
): void {
  if (frame.kind === 'SOURCE_MATERIALIZATION') {
    void handleSourceMaterialization(frame, ws, link, sourceFrames).catch(() =>
      ws.close(1011, 'materialization ack failed'),
    );
    return;
  }
  if (frame.kind === 'SOURCE_WORKTREE') {
    void handleSourceWorktree(frame, ws, link, sourceFrames).catch(() =>
      ws.close(1011, 'worktree ack failed'),
    );
    return;
  }
  if (frame.kind === 'SOURCE_SWITCH_BRANCH') {
    void handleSourceSwitchBranch(frame, link, sourceFrames).catch(() =>
      ws.close(1011, 'branch switch ack failed'),
    );
    return;
  }
  if (frame.kind === 'SOURCE_OPERATION_HEARTBEAT') {
    void handleSourceOperationHeartbeat(frame, ws, link, sourceFrames).catch(() =>
      ws.close(1011, 'operation heartbeat failed'),
    );
    return;
  }
  if (
    frame.kind === 'SOURCE_REPO_STATE' ||
    frame.kind === 'SOURCE_REMOVE_ACK' ||
    frame.kind === 'SOURCE_RELOCATE_ACK' ||
    frame.kind === 'SOURCE_CANCEL_ACK'
  ) {
    handleSourceOperationAck(frame, link, sourceFrames, frame.kind);
  }
}

async function handleConnect(
  frame: Record<string, unknown>,
  ws: WSContext,
  link: PeerLink,
  input: FrameHandlers,
): Promise<void> {
  if (link.get() !== null) {
    ws.close(1008, 'already connected');
    return;
  }
  if (
    typeof frame.orgId !== 'string' ||
    typeof frame.nodeId !== 'string' ||
    typeof frame.token !== 'string'
  ) {
    ws.close(1008, 'connect requires orgId, nodeId and token');
    return;
  }
  const row = await input.nodes.findByTokenHash(frame.orgId, hashNodeToken(frame.token));
  if (!row || row.id !== frame.nodeId) {
    ws.close(1008, 'node unauthorized');
    return;
  }
  if (link.isClosed?.()) {
    return;
  }
  const connectionId = input.hub.attachPeer(
    frame.orgId,
    row.id,
    (payload) => {
      if (ws.readyState !== 1) {
        throw new Error('worker socket is not open');
      }
      ws.send(payload);
    },
    () => ws.close(1000, 'disconnected by relay'),
  );
  link.set({ orgId: frame.orgId, nodeId: row.id, connectionId });
  await input.hub.notePing({
    orgId: frame.orgId,
    nodeId: row.id,
    dockerAvailable: readDockerAvailable(frame.dockerAvailable),
    osSandboxAvailable: readOsSandboxAvailable(frame.osSandboxAvailable),
  });
  const snapshot = await input.buildSnapshot.execute(frame.orgId);
  if (link.isClosed?.()) {
    return;
  }
  ws.send(JSON.stringify({ kind: 'CONNECTED', nodeId: row.id, snapshot }));
  input.fleetEvents.emit(frame.orgId);
}

async function handleSnapshotAck(
  frame: Record<string, unknown>,
  ws: WSContext,
  link: PeerLink,
  snapshotAcks: NodeSnapshotAckPort,
  fleetEvents: FleetEventsPort,
): Promise<void> {
  const current = link.get();
  if (current === null) {
    ws.close(1008, 'connect first');
    return;
  }
  const parsed = SnapshotAckFrameSchema.safeParse(frame);
  if (!parsed.success) {
    return;
  }
  await snapshotAcks.record(
    current.orgId,
    current.nodeId,
    parsed.data.revision,
    parsed.data.status,
  );
  fleetEvents.emit(current.orgId);
}

async function handlePing(ws: WSContext, link: PeerLink, hub: FleetHubPort): Promise<void> {
  const current = link.get();
  if (current === null) {
    ws.close(1008, 'connect first');
    return;
  }
  await hub.notePing({ orgId: current.orgId, nodeId: current.nodeId });
}

function handleProxyResult(
  frame: Record<string, unknown>,
  ws: WSContext,
  link: PeerLink,
  hub: FleetHubPort,
): void {
  const current = link.get();
  if (current === null) {
    ws.close(1008, 'connect first');
    return;
  }
  if (typeof frame.requestId !== 'string') {
    return;
  }
  const result = readProxyResult(frame.result);
  if (!result) {
    return;
  }
  hub.resolveProxyResult(frame.requestId, result, {
    orgId: current.orgId,
    nodeId: current.nodeId,
  });
}

async function handleRunEvent(
  frame: Record<string, unknown>,
  ws: WSContext,
  link: PeerLink,
  ingest: IngestRunEventUseCase,
): Promise<void> {
  const current = link.get();
  if (current === null) {
    ws.close(1008, 'connect first');
    return;
  }
  if (
    typeof frame.runId !== 'string' ||
    typeof frame.leaseEpoch !== 'number' ||
    typeof frame.fromSeq !== 'number' ||
    !Array.isArray(frame.events)
  ) {
    return;
  }
  const events = frame.events.filter(
    (item): item is Record<string, unknown> =>
      item !== null && typeof item === 'object' && !Array.isArray(item),
  );
  const result = await ingest.execute({
    orgId: current.orgId,
    nodeId: current.nodeId,
    runId: frame.runId,
    leaseEpoch: frame.leaseEpoch,
    fromSeq: frame.fromSeq,
    events,
  });
  try {
    ws.send(
      JSON.stringify({
        kind: 'RUN_EVENT_ACK',
        runId: frame.runId,
        accepted: result.accepted,
        lastSeq: result.lastSeq,
      }),
    );
  } catch {
    // ignore
  }
}
