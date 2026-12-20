import { Injectable } from '@harnesys/brix';
import { FleetHubPort } from '../../domain/fleet/fleet-hub.port.ts';
import {
  parseWorkflowScriptEventPayload,
  type WorkflowScriptEventListener,
  WorkflowScriptRunPort,
  type WorkflowScriptCancelInput,
  type WorkflowScriptEventPayload,
  type WorkflowScriptRecordInput,
  type WorkflowScriptRecordResult,
  type WorkflowScriptRunRequest,
  type WorkflowScriptStartInput,
  type WorkerScriptRunResult,
  workflowScriptRunIdOf,
} from '../../domain/fleet/workflow-script-run.port.ts';

interface Waiter {
  resolve: (result: WorkerScriptRunResult | null) => void;
  timer?: ReturnType<typeof setTimeout>;
  signal?: AbortSignal;
  onAbort?: () => void;
}

@Injectable()
export class WorkflowScriptRunHubAdapter extends WorkflowScriptRunPort {
  private readonly results = new Map<string, WorkerScriptRunResult>();
  private readonly eventLog = new Map<string, WorkflowScriptEventPayload[]>();
  private readonly waiters = new Map<string, Set<Waiter>>();
  private readonly listeners = new Set<WorkflowScriptEventListener>();

  constructor(private readonly hub: FleetHubPort) {
    super();
  }

  override async start(input: WorkflowScriptStartInput): Promise<void> {
    const command = {
      type: 'WORK_SCRIPT_RUN' as const,
      ...input.request,
    };
    await this.hub.routeCommand(input.nodeId, command);
  }

  override async cancel(input: WorkflowScriptCancelInput): Promise<void> {
    await this.hub.routeCommand(input.nodeId, {
      type: 'WORK_SCRIPT_CANCEL',
      scriptId: input.scriptId,
      ...(input.reason === undefined ? {} : { reason: input.reason }),
    });
  }

  override async record(input: WorkflowScriptRecordInput): Promise<WorkflowScriptRecordResult> {
    let scriptId: string | null = null;
    let lastSeq = 0;
    let accepted = 0;
    for (const raw of input.events) {
      const event = parseWorkflowScriptEventPayload(raw);
      if (event === null) {
        continue;
      }
      if (scriptId === null) {
        scriptId = event.scriptId;
      }
      if (event.scriptId !== scriptId) {
        continue;
      }
      lastSeq = Math.max(lastSeq, event.seq);
      accepted += 1;
      const key = keyOf(input.orgId, event.scriptId);
      this.pushEvent(key, event);
      for (const listener of this.listeners) {
        try {
          listener({ orgId: input.orgId, nodeId: input.nodeId, event });
        } catch {
          // observer failure must not break event ingestion
        }
      }
      if (event.phase === 'completed' && event.result !== undefined) {
        this.results.set(key, event.result);
        this.resolveWaiters(key, event.result);
      }
    }
    return { scriptId, accepted, lastSeq };
  }

  override async result(orgId: string, scriptId: string): Promise<WorkerScriptRunResult | null> {
    return this.results.get(keyOf(orgId, scriptId)) ?? null;
  }

  override async events(orgId: string, scriptId: string): Promise<WorkflowScriptEventPayload[]> {
    return [...(this.eventLog.get(keyOf(orgId, scriptId)) ?? [])];
  }

  override waitForResult(
    orgId: string,
    scriptId: string,
    opts: { timeoutMs?: number; signal?: AbortSignal } = {},
  ): Promise<WorkerScriptRunResult | null> {
    const key = keyOf(orgId, scriptId);
    const existing = this.results.get(key);
    if (existing !== undefined) {
      return Promise.resolve(existing);
    }
    if (opts.signal?.aborted) {
      return Promise.resolve(null);
    }
    return new Promise((resolve) => {
      const waiter: Waiter = { resolve };
      if (opts.timeoutMs !== undefined) {
        waiter.timer = setTimeout(() => {
          this.removeWaiter(key, waiter);
          resolve(null);
        }, opts.timeoutMs);
      }
      if (opts.signal !== undefined) {
        waiter.signal = opts.signal;
        waiter.onAbort = () => {
          this.removeWaiter(key, waiter);
          resolve(null);
        };
        opts.signal.addEventListener('abort', waiter.onAbort, { once: true });
      }
      const set = this.waiters.get(key) ?? new Set<Waiter>();
      set.add(waiter);
      this.waiters.set(key, set);
    });
  }

  override subscribe(listener: WorkflowScriptEventListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private pushEvent(key: string, event: WorkflowScriptEventPayload): void {
    const list = this.eventLog.get(key) ?? [];
    if (list.length >= 500) {
      list.shift();
    }
    list.push(event);
    this.eventLog.set(key, list);
  }

  private resolveWaiters(key: string, result: WorkerScriptRunResult): void {
    const set = this.waiters.get(key);
    if (set === undefined) {
      return;
    }
    this.waiters.delete(key);
    for (const waiter of set) {
      if (waiter.timer !== undefined) {
        clearTimeout(waiter.timer);
      }
      if (waiter.signal !== undefined && waiter.onAbort !== undefined) {
        waiter.signal.removeEventListener('abort', waiter.onAbort);
      }
      waiter.resolve(result);
    }
  }

  private removeWaiter(key: string, waiter: Waiter): void {
    const set = this.waiters.get(key);
    if (set === undefined) {
      return;
    }
    set.delete(waiter);
    if (waiter.timer !== undefined) {
      clearTimeout(waiter.timer);
    }
    if (waiter.signal !== undefined && waiter.onAbort !== undefined) {
      waiter.signal.removeEventListener('abort', waiter.onAbort);
    }
    if (set.size === 0) {
      this.waiters.delete(key);
    }
  }
}

function keyOf(orgId: string, scriptId: string): string {
  return `${orgId}:${scriptId}`;
}

export { workflowScriptRunIdOf };
