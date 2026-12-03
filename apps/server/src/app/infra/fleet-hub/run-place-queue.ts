import type { NodeCommandQueuePort } from '../../domain/fleet/node-command-queue.port.ts';

export interface AcknowledgeRunPlaceInput {
  orgId: string;
  nodeId: string;
  runId: string;
  leaseEpoch: number;
}

export interface RunPlaceAck {
  runId: string;
  leaseEpoch: number;
}

export function readRunPlaceAck(frame: Record<string, unknown>): RunPlaceAck | null {
  if (typeof frame.runId !== 'string' || typeof frame.leaseEpoch !== 'number') {
    return null;
  }
  return { runId: frame.runId, leaseEpoch: frame.leaseEpoch };
}

export async function acknowledgeQueuedRunPlace(
  commands: NodeCommandQueuePort,
  input: AcknowledgeRunPlaceInput,
): Promise<void> {
  await commands.removeByRunPlace(input.orgId, input.nodeId, input.runId, input.leaseEpoch);
}
