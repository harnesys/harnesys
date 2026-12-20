import { WorkflowRunKickPort } from '../../../domain/workflow/run/workflow-run-kick.port.ts';

export type WorkflowRunKickHandler = (orgId: string, runId: string) => Promise<void> | void;

/** Serializes best-effort coordinator wake-ups without executing critical state in memory. */
export class WorkflowRunKicker extends WorkflowRunKickPort {
  private handler: WorkflowRunKickHandler | null = null;
  private queue: Array<{ orgId: string; runId: string }> = [];
  private scheduled = false;
  private chain: Promise<void> = Promise.resolve();
  private totalProcessed = 0;

  register(handler: WorkflowRunKickHandler): void {
    this.handler = handler;
  }

  override kick(orgId: string, runId: string): void {
    if (this.handler === null) {
      return;
    }
    this.queue.push({ orgId, runId });
    if (this.scheduled) {
      return;
    }
    this.scheduled = true;
    queueMicrotask(() => {
      this.scheduled = false;
      void this.flush();
    });
  }

  async idle(): Promise<number> {
    const start = this.totalProcessed;
    for (;;) {
      await this.flush();
      if (this.queue.length === 0) {
        return this.totalProcessed - start;
      }
    }
  }

  async flush(): Promise<number> {
    const start = this.totalProcessed;
    const handler = this.handler;
    if (handler === null) {
      this.queue.length = 0;
      return 0;
    }
    this.chain = this.chain.then(async () => {
      while (this.queue.length > 0) {
        const next = this.queue.shift();
        if (next === undefined) {
          break;
        }
        try {
          await handler(next.orgId, next.runId);
          this.totalProcessed += 1;
        } catch {
          // handler logs its own failures; keep the queue moving
        }
      }
    });
    await this.chain;
    return this.totalProcessed - start;
  }
}
