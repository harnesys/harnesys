import { Inject, Injectable, Logger, type ModuleInitHook } from '@harnesys/brix';
import type { WorkflowRunRecord } from '../../../domain/workflow/run/workflow-run.ts';
import { WorkflowRuntimeEventsPort } from '../../../domain/workflow/run/workflow-runtime-events.port.ts';
import { WorkflowThreadEventPort } from '../../../domain/workflow/run/workflow-thread-event.port.ts';

/**
 * Mirrors workflow run lifecycle transitions into the origin thread. Kept as a
 * runtime-event subscriber instead of a direct launcher/settlement dependency
 * so the workflow thread-event adapter can drain the thread queue without
 * forming a DI cycle through LocalExecutorPort.
 */
@Injectable()
export class WorkflowThreadEventBridge implements ModuleInitHook {
  private unsubscribe: (() => void) | null = null;
  private readonly logger: Logger;

  constructor(
    private readonly runtimeEvents: WorkflowRuntimeEventsPort,
    private readonly threadEvents: WorkflowThreadEventPort,
    @Inject(Logger) logger: Logger,
  ) {
    this.logger = logger.child('workflow-thread-event-bridge');
  }

  onModuleInit(): void {
    this.unsubscribe = this.runtimeEvents.subscribe((event) => {
      if (event.type !== 'run') {
        return;
      }
      if (event.action === 'created') {
        this.recordStarted(event.run, event.at);
      } else if (event.action === 'settled') {
        this.recordSettled(event.run, event.at);
      }
    });
  }

  onModuleDestroy(): void {
    this.unsubscribe?.();
    this.unsubscribe = null;
  }

  private recordStarted(run: WorkflowRunRecord, at: string): void {
    if (run.origin !== 'thread' || run.originRef?.threadId === undefined) {
      return;
    }
    void this.threadEvents
      .recordRunStarted({
        orgId: run.orgId,
        runId: run.id,
        workflowId: run.definitionId,
        workflowName: run.definitionName ?? run.definitionId,
        status: run.status,
        origin: run.origin,
        originRef: run.originRef,
        at,
      })
      .catch((error: unknown) => {
        this.logger.warn(
          {
            orgId: run.orgId,
            runId: run.id,
            error: error instanceof Error ? error.message : String(error),
          },
          'workflow run started thread event failed',
        );
      });
  }

  private recordSettled(run: WorkflowRunRecord, at: string): void {
    if (run.origin !== 'thread' || run.originRef?.threadId === undefined) {
      return;
    }
    void this.threadEvents
      .recordRunSettled({
        orgId: run.orgId,
        runId: run.id,
        workflowId: run.definitionId,
        workflowName: run.definitionName ?? run.definitionId,
        status: run.status,
        outcome: run.outcome,
        stopReason: run.stopReason ?? null,
        verdict: run.verdict ?? null,
        errorCode: run.errorCode ?? null,
        errorMessage: run.error?.message ?? null,
        origin: run.origin,
        originRef: run.originRef,
        at,
      })
      .catch((error: unknown) => {
        this.logger.warn(
          {
            orgId: run.orgId,
            runId: run.id,
            error: error instanceof Error ? error.message : String(error),
          },
          'workflow run settle thread event failed',
        );
      });
  }
}
