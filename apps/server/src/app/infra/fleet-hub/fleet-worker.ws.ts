import type { Container } from '@harnesys/brix';
import { Logger } from '@harnesys/brix';
import { BuildOrgExecutionSnapshotUseCase } from '../../application/fleet/build-org-execution-snapshot.use-case.ts';
import { IngestRunEventUseCase } from '../../application/fleet/ingest-run-event.use-case.ts';
import { FleetEventsPort } from '../../domain/fleet/fleet-events.port.ts';
import { FleetHubPort } from '../../domain/fleet/fleet-hub.port.ts';
import { NodeCommandQueuePort } from '../../domain/fleet/node-command-queue.port.ts';
import { NodeRepository } from '../../domain/fleet/node-repository.port.ts';
import { NodeSnapshotAckPort } from '../../domain/fleet/node-snapshot-ack.port.ts';
import { WorkflowScriptRunPort } from '../../domain/fleet/workflow-script-run.port.ts';
import { MaterializationEventsPort } from '../../domain/source/materialization-events.port.ts';
import { SourcePathLockPort } from '../../domain/source/path-lock.ts';
import { RepositoryWorktreePort } from '../../domain/source/repository-worktree.port.ts';
import { SourceMaterializationPort } from '../../domain/source/source-materialization.port.ts';
import { WorktreeEventsPort } from '../../domain/source/worktree-events.port.ts';
import { bunWebsocket, upgradeWebSocket } from '../ws/bun-websocket.ts';
import type { SourceFrameDeps } from './fleet-worker.source-frames.ts';
import { handleFrame } from './fleet-worker.ws-frames.ts';

export { bunWebsocket as fleetWorkerWebsocket };

interface PeerLink {
  get(): { orgId: string; nodeId: string } | null;
  set(value: { orgId: string; nodeId: string } | null): void;
}

interface HonoLike {
  get(path: string, handler: unknown): unknown;
}

export function registerFleetWorkerWs(app: HonoLike, container: Container): void {
  const hub = container.resolve<FleetHubPort>(FleetHubPort);
  const fleetEvents = container.resolve<FleetEventsPort>(FleetEventsPort);
  const nodes = container.resolve<NodeRepository>(NodeRepository);
  const ingest = container.resolve<IngestRunEventUseCase>(IngestRunEventUseCase);
  const materializations = container.resolve<SourceMaterializationPort>(SourceMaterializationPort);
  const materializationEvents =
    container.resolve<MaterializationEventsPort>(MaterializationEventsPort);
  const worktrees = container.resolve<RepositoryWorktreePort>(RepositoryWorktreePort);
  const worktreeEvents = container.resolve<WorktreeEventsPort>(WorktreeEventsPort);
  const locks = container.resolve<SourcePathLockPort>(SourcePathLockPort);
  const sourceFrames: SourceFrameDeps = {
    materializations,
    materializationEvents,
    worktrees,
    worktreeEvents,
    locks,
    log: container.resolve<Logger>(Logger).child('fleet-worker'),
  };
  const buildSnapshot = container.resolve<BuildOrgExecutionSnapshotUseCase>(
    BuildOrgExecutionSnapshotUseCase,
  );
  const snapshotAcks = container.resolve<NodeSnapshotAckPort>(NodeSnapshotAckPort);
  const commands = container.resolve<NodeCommandQueuePort>(NodeCommandQueuePort);
  const scriptRuns = container.resolve<WorkflowScriptRunPort>(WorkflowScriptRunPort);

  app.get(
    '/api/fleet/worker',
    upgradeWebSocket(() => {
      let linked: { orgId: string; nodeId: string } | null = null;
      const link: PeerLink = {
        get: () => linked,
        set: (value) => {
          linked = value;
        },
      };
      return {
        onMessage: async (evt, ws) => {
          await handleFrame({
            data: evt.data,
            ws,
            link,
            hub,
            fleetEvents,
            nodes,
            ingest,
            sourceFrames,
            buildSnapshot,
            snapshotAcks,
            commands,
            scriptRuns,
          });
        },
        onClose: () => {
          const current = link.get();
          link.set(null);
          if (current !== null) {
            hub.detachPeer(current.nodeId);
          }
        },
      };
    }),
  );
}
