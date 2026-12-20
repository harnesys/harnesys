import type { Logger } from '@harnesys/brix';
import type {
  DelegatedApprovalAsk,
  DelegatedApprovalOutcome,
  DelegatedApprovalPort,
} from 'harnesys';
import type { ApprovalRequester } from '../../application/approvals/approval-request.service.ts';
import type { ApprovalResumePlan } from '../../domain/approval/approval.ts';
import type { ApprovalEventsPort } from '../../domain/approval/approval-events.port.ts';
import type { ApprovalStorePort } from '../../domain/approval/approval-store.port.ts';
import { approvalRequestForPark } from '../../domain/approval/park-observer.ts';
import type { MachineConfigPort } from '../../domain/machine/machine-config.port.ts';

export interface DelegatedApprovalHubDeps {
  orgId: string;
  requests: ApprovalRequester;
  approvals: ApprovalStorePort;
  approvalEvents?: ApprovalEventsPort;
  machineConfig: MachineConfigPort;
  logger?: Logger;
}

export interface DelegatedApprovalHubCreateDeps {
  orgId: string;
  approvalRequests?: ApprovalRequester;
  approvals?: ApprovalStorePort;
  approvalEvents?: ApprovalEventsPort;
  machineConfig: MachineConfigPort;
  logger?: Logger;
}

export function delegatedResolveHook(hub: DelegatedApprovalHub | undefined): {
  resolveDelegated?: (
    runId: string,
    interruptId: string,
    plan: ApprovalResumePlan,
    note?: string,
  ) => boolean;
} {
  if (hub === undefined) {
    return {};
  }
  return {
    resolveDelegated: (runId, interruptId, plan, note) =>
      hub.resolve(runId, interruptId, plan, note),
  };
}

export function createDelegatedApprovalHub(
  deps: DelegatedApprovalHubCreateDeps,
): DelegatedApprovalHub | undefined {
  if (deps.approvalRequests === undefined || deps.approvals === undefined) {
    return undefined;
  }
  return new DelegatedApprovalHub({
    orgId: deps.orgId,
    requests: deps.approvalRequests,
    approvals: deps.approvals,
    ...(deps.approvalEvents === undefined ? {} : { approvalEvents: deps.approvalEvents }),
    machineConfig: deps.machineConfig,
    ...(deps.logger === undefined ? {} : { logger: deps.logger }),
  });
}

interface Waiter {
  settled: boolean;
  resolve: (outcome: DelegatedApprovalOutcome) => void;
  detach: () => void;
}

export class DelegatedApprovalHub implements DelegatedApprovalPort {
  private readonly waiters = new Map<string, Waiter>();

  constructor(private readonly deps: DelegatedApprovalHubDeps) {}

  async ask(input: DelegatedApprovalAsk): Promise<DelegatedApprovalOutcome> {
    if (input.parentRunId === '') {
      return { status: 'unavailable', reason: 'parent run id is missing' };
    }
    const key = waiterKey(input.runId, input.interruptId);
    const pending = new Promise<DelegatedApprovalOutcome>((resolve) => {
      const waiter: Waiter = {
        settled: false,
        resolve: (outcome) => {
          if (waiter.settled) {
            return;
          }
          waiter.settled = true;
          this.waiters.delete(key);
          waiter.detach();
          resolve(outcome);
        },
        detach: () => {},
      };
      this.waiters.set(key, waiter);
      const onAbort = (): void => {
        waiter.resolve({ status: 'unavailable', reason: 'the child run was aborted' });
        void this.cancelApprovals(input.runId);
      };
      input.signal?.addEventListener('abort', onAbort, { once: true });
      waiter.detach = () => input.signal?.removeEventListener('abort', onAbort);
      if (input.signal?.aborted === true) {
        onAbort();
      }
    });
    try {
      const draft = approvalRequestForPark(
        {
          runId: input.runId,
          threadId: input.threadId,
          askId: input.interruptId,
          source: input.interruptSource,
          prompt: input.reason,
          ...(input.tool !== undefined ? { tool: input.tool } : {}),
        },
        input.parentAgentId,
        {
          host: this.deps.machineConfig.get().id,
          cwd: input.fileRuntime.cwd,
          runtime: input.fileRuntime.runtime,
        },
      );
      await this.deps.requests.request(this.deps.orgId, {
        ...draft,
        context: {
          ...draft.context,
          delegated: { agentId: input.agentId, name: input.agentName },
        },
        question: `${input.agentName}: ${draft.question}`,
      });
      if (input.signal?.aborted === true) {
        await this.cancelApprovals(input.runId);
      }
    } catch (error) {
      this.waiters.get(key)?.resolve({ status: 'unavailable', reason: errorMessageOf(error) });
    }
    return await pending;
  }

  resolve(runId: string, interruptId: string, plan: ApprovalResumePlan, note?: string): boolean {
    const waiter = this.waiters.get(waiterKey(runId, interruptId));
    if (waiter === undefined) {
      return false;
    }
    const approved = plan.decision !== 'deny';
    waiter.resolve(
      approved
        ? {
            status: 'approved',
            ...(plan.scope === undefined ? {} : { scope: plan.scope }),
          }
        : { status: 'denied', ...(note === undefined ? {} : { note }) },
    );
    return true;
  }

  close(): void {
    for (const waiter of [...this.waiters.values()]) {
      waiter.resolve({ status: 'unavailable', reason: 'the org runtime is closing' });
    }
    this.waiters.clear();
  }

  private async cancelApprovals(runId: string): Promise<void> {
    try {
      const cancelled = await this.deps.approvals.markRunCancelled(this.deps.orgId, runId);
      for (const approval of cancelled) {
        this.deps.approvalEvents?.emit(this.deps.orgId, { type: 'cancelled', approval });
      }
    } catch (error) {
      this.deps.logger?.warn(
        { orgId: this.deps.orgId, runId, error },
        'delegated approval cancel failed',
      );
    }
  }
}

function waiterKey(runId: string, interruptId: string): string {
  return `${runId}:${interruptId}`;
}

function errorMessageOf(error: unknown): string {
  return error instanceof Error && error.message ? error.message : String(error);
}
