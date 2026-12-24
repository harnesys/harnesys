import type { AcceptedRunResponse } from '@harnesys/contracts';
import type { EvalStreamEvent } from '../../domain/eval/eval-events.ts';
import type {
  EvalCancelReason,
  EvalRunLink,
  EvalRunnerStartRequest,
} from '../../domain/eval/eval-runner.port.ts';
import type { Principal } from '../../domain/identity/principal.ts';

export interface AgentCancelTarget {
  threadId: string;
  runId: string;
}

export interface AgentFailedResult {
  kind: 'failed';
  event: EvalStreamEvent;
}

export interface AgentStoppedResult {
  kind: 'stopped';
}

export interface AgentReadyResult {
  kind: 'ready';
  threadId: string;
  runId: string;
}

export interface ThreadReadyResult {
  kind: 'ready';
  threadId: string;
}

export interface SentReadyResult {
  kind: 'ready';
  response: AcceptedRunResponse;
}

export interface AcceptedReadyResult {
  kind: 'ready';
  runId: string;
}

export type AgentPrepResult = AgentReadyResult | AgentFailedResult | AgentStoppedResult;
export type ThreadPrepResult = ThreadReadyResult | AgentFailedResult;
export type SentRunResult = SentReadyResult | AgentFailedResult;
export type AcceptedResult = AcceptedReadyResult | AgentFailedResult;

export class AgentRunControl {
  private threadId: string | null = null;
  private runId: string | null = null;
  private cancelIntent: EvalCancelReason | null = null;
  private cancelPromise: Promise<void> | null = null;
  private terminalSeen = false;
  private finished = false;

  constructor(
    private readonly sendCancel: (
      target: AgentCancelTarget,
      reason: EvalCancelReason,
    ) => Promise<void>,
  ) {}

  get intent(): EvalCancelReason | null {
    return this.cancelIntent;
  }

  setThreadId(threadId: string): void {
    this.threadId = threadId;
  }

  setRunId(runId: string): void {
    this.runId = runId;
  }

  /** Point cancellation at a follow-up run woken by background work. */
  beginRun(runId: string): void {
    this.runId = runId;
    this.terminalSeen = false;
    this.cancelPromise = null;
    if (this.cancelIntent !== null) {
      void this.flushCancel();
    }
  }

  markTerminal(): void {
    this.terminalSeen = true;
  }

  markFinished(): void {
    this.finished = true;
  }

  async cancel(reason: EvalCancelReason): Promise<void> {
    if (this.cancelIntent === null) {
      this.cancelIntent = reason;
    }
    if (this.finished || this.terminalSeen) {
      return;
    }
    await this.flushCancel();
  }

  async flushCancel(): Promise<void> {
    if (this.cancelIntent === null) {
      return;
    }
    const threadId = this.threadId;
    const runId = this.runId;
    if (threadId === null || runId === null) {
      return;
    }
    if (this.cancelPromise === null) {
      this.cancelPromise = this.sendCancel({ threadId, runId }, this.cancelIntent);
    }
    await this.cancelPromise;
  }
}

export function hasAgentAccess(request: EvalRunnerStartRequest): boolean {
  const principal: Principal = request.principal;
  return (
    principal.kind === 'user' &&
    principal.orgId === request.orgId &&
    principal.capabilities.includes('desk.write')
  );
}

export function failedResult(code: string, message: string): AgentFailedResult {
  return { kind: 'failed', event: runFailed(code, message) };
}

export function runFailed(code: string, message: string): EvalStreamEvent {
  return { type: 'run.failed', code, message };
}

export interface LinkageChannel {
  readonly linkage: AsyncIterable<EvalRunLink | null>;
  push(link: EvalRunLink | null): void;
  close(): void;
}

export function createLinkageChannel(): LinkageChannel {
  const pending: Array<EvalRunLink | null> = [];
  let wake: (() => void) | null = null;
  let closed = false;
  const notify = (): void => {
    const current = wake;
    wake = null;
    current?.();
  };
  const linkage = (async function* (): AsyncGenerator<EvalRunLink | null> {
    for (;;) {
      if (pending.length > 0) {
        yield pending.shift() ?? null;
        continue;
      }
      if (closed) {
        return;
      }
      await new Promise<void>((resolve) => {
        wake = resolve;
      });
    }
  })();
  return {
    linkage,
    push: (link) => {
      if (closed) {
        return;
      }
      pending.push(link);
      notify();
    },
    close: () => {
      if (closed) {
        return;
      }
      closed = true;
      notify();
    },
  };
}

export function cancelReasonText(reason: EvalCancelReason): string {
  if (reason === 'timeout') {
    return 'eval timeout';
  }
  if (reason === 'shutdown') {
    return 'server shutdown';
  }
  if (reason === 'budget') {
    return 'eval case budget exceeded';
  }
  return 'run cancelled by user';
}

export function messageOf(error: unknown): string {
  if (error instanceof Error && error.message.length > 0) {
    return error.message;
  }
  return String(error);
}
