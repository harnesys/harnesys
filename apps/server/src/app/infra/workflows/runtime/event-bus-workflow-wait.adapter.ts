import { Inject, Injectable, Logger } from '@harnesys/brix';
import { EventBusPort, type HostEventSubscription } from '../../../domain/events/event-bus.port.ts';
import { WorkflowClockPort } from '../../../domain/workflow/run/workflow-clock.port.ts';
import type {
  WorkflowWaitEventPollResult,
  WorkflowWaitEventStartInput,
} from '../../../domain/workflow/run/workflow-wait-event.port.ts';
import { WorkflowWaitEventPort } from '../../../domain/workflow/run/workflow-wait-event.port.ts';

interface WaitEntry {
  key: string;
  eventName: string;
  filter?: Record<string, unknown>;
  startedAtMs: number;
  timeoutMs: number;
  subscription?: HostEventSubscription;
  matched: boolean;
  payload?: unknown;
  timedOut: boolean;
}

function matchesFilter(filter: Record<string, unknown> | undefined, payload: unknown): boolean {
  if (filter === undefined) {
    return true;
  }
  if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) {
    return false;
  }
  const record = payload as Record<string, unknown>;
  return Object.entries(filter).every(([key, value]) => record[key] === value);
}

/**
 * In-process EventBus adapter for workflow wait-event steps. Subscriptions are
 * re-created from the durable attempt start time after a restart; events emitted
 * while no subscription existed are not replayed (a persistent subscription
 * adapter can replace this without changing the port).
 */
@Injectable()
export class EventBusWorkflowWaitAdapter extends WorkflowWaitEventPort {
  private readonly waits = new Map<string, WaitEntry>();

  constructor(
    private readonly bus: EventBusPort,
    private readonly clock: WorkflowClockPort,
    @Inject(Logger) private readonly logger: Logger,
  ) {
    super();
  }

  override async start(input: WorkflowWaitEventStartInput): Promise<void> {
    const key = this.keyOf(input.orgId, input.runId, input.stepPathKey);
    const existing = this.waits.get(key);
    if (existing !== undefined) {
      return;
    }
    const entry: WaitEntry = {
      key,
      eventName: input.eventName,
      ...(input.filter === undefined ? {} : { filter: input.filter }),
      startedAtMs: Date.parse(input.startedAt),
      timeoutMs: input.timeoutMs,
      matched: false,
      timedOut: false,
    };
    this.waits.set(key, entry);
    entry.subscription = this.bus.subscribe(input.orgId, [input.eventName], (envelope) => {
      const current = this.waits.get(key);
      if (current === undefined || current.matched) {
        return;
      }
      if (envelope.name !== input.eventName) {
        return;
      }
      if (!matchesFilter(input.filter, envelope.payload)) {
        return;
      }
      current.matched = true;
      current.payload = envelope.payload;
      current.subscription?.close();
      current.subscription = undefined;
    });
  }

  override async poll(input: {
    orgId: string;
    runId: string;
    stepPathKey: string;
  }): Promise<WorkflowWaitEventPollResult> {
    const key = this.keyOf(input.orgId, input.runId, input.stepPathKey);
    const entry = this.waits.get(key);
    if (entry === undefined) {
      return { status: 'timeout' };
    }
    if (entry.matched) {
      const payload = entry.payload;
      this.cleanup(key);
      return { status: 'matched', payload };
    }
    const deadline = entry.startedAtMs + entry.timeoutMs;
    if (!Number.isFinite(deadline) || this.clock.nowMs() >= deadline) {
      entry.timedOut = true;
      this.logger.debug({ key, eventName: entry.eventName }, 'workflow wait timed out');
      return { status: 'timeout' };
    }
    return { status: 'pending' };
  }

  override async cancel(input: {
    orgId: string;
    runId: string;
    stepPathKey: string;
  }): Promise<void> {
    this.cleanup(this.keyOf(input.orgId, input.runId, input.stepPathKey));
  }

  private cleanup(key: string): void {
    const entry = this.waits.get(key);
    if (entry === undefined) {
      return;
    }
    entry.subscription?.close();
    this.waits.delete(key);
  }

  private keyOf(orgId: string, runId: string, stepPathKey: string): string {
    return `${orgId}\u0000${runId}\u0000${stepPathKey}`;
  }
}
