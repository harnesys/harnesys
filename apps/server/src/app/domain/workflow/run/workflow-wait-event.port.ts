export interface WorkflowWaitEventStartInput {
  orgId: string;
  runId: string;
  stepPathKey: string;
  eventName: string;
  filter?: Record<string, unknown>;
  timeoutMs: number;
  startedAt: string;
}

export type WorkflowWaitEventPollResult =
  | { status: 'pending' }
  | { status: 'matched'; payload: unknown }
  | { status: 'timeout' };

/**
 * Durable wait-event boundary. An implementation subscribes to platform/webhook
 * events (in-process EventBus or a persistent subscription store) and exposes a
 * pollable state keyed by (orgId, runId, stepPathKey) so the coordinator can
 * recover across ticks/restarts.
 */
export abstract class WorkflowWaitEventPort {
  abstract start(input: WorkflowWaitEventStartInput): Promise<void>;
  abstract poll(input: {
    orgId: string;
    runId: string;
    stepPathKey: string;
  }): Promise<WorkflowWaitEventPollResult>;
  abstract cancel(input: {
    orgId: string;
    runId: string;
    stepPathKey: string;
  }): Promise<void>;
}
