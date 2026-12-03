import type { WorkerCommand } from './worker-command.ts';

export abstract class NodeCommandQueuePort {
  abstract enqueue(orgId: string, nodeId: string, command: WorkerCommand): Promise<void>;
  abstract list(
    orgId: string,
    nodeId: string,
  ): Promise<Array<{ id: string; command: WorkerCommand }>>;
  abstract claim(orgId: string, nodeId: string, id: string): Promise<WorkerCommand | null>;
  abstract complete(orgId: string, id: string): Promise<void>;
  abstract release(orgId: string, id: string): Promise<void>;
  abstract remove(orgId: string, id: string): Promise<void>;
  abstract removeByRunPlace(
    orgId: string,
    nodeId: string,
    runId: string,
    maxLeaseEpoch?: number,
  ): Promise<void>;
  abstract drain(
    orgId: string,
    nodeId: string,
    deliver: (command: WorkerCommand) => Promise<boolean>,
  ): Promise<void>;
}
