import { Injectable } from '@harnesys/brix';
import type { RetryRunResponse } from '@harnesys/contracts';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import { RunAdmissionPort } from '../../domain/fleet/run-admission.port.ts';
import type { RunCapacityDecision } from '../../domain/fleet/run-capacity.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { LocalExecutorPort } from '../../domain/thread/local-executor.port.ts';
import {
  RunConflictException,
  RunNotFoundException,
  ThreadNotFoundException,
  ThreadValidationException,
} from '../../domain/thread/thread.error.ts';
import { ThreadRepositoryPort } from '../../domain/thread/thread-repository.port.ts';
import { AdmitRunCapacityUseCase } from '../fleet/admit-run-capacity.use-case.ts';
import { ThreadAccessService } from './thread-access.service.ts';

export interface RetryRunRequest {
  orgId: string;
  threadId: string;
  runId: string;
  principal?: Principal;
}

@Injectable()
export class RetryRunUseCase {
  constructor(
    private readonly threads: ThreadRepositoryPort,
    private readonly executor: LocalExecutorPort,
    private readonly agents: AgentRegistryPort,
    private readonly admit: AdmitRunCapacityUseCase,
    private readonly admission: RunAdmissionPort,
    private readonly access: ThreadAccessService,
  ) {}

  async execute(request: RetryRunRequest): Promise<RetryRunResponse> {
    const thread = await this.threads.findById(request.orgId, request.threadId);
    if (!thread) {
      throw new ThreadNotFoundException(request.threadId);
    }
    if (request.principal) {
      await this.access.assertWrite(request.orgId, thread, request.principal);
    }
    const lifecycle = await this.executor.lifecycle(request.orgId);
    const rec = await lifecycle.get(request.runId);
    if (!rec || rec.threadId !== request.threadId) {
      throw new RunNotFoundException(request.runId);
    }
    if (rec.status === 'needs_input') {
      throw new RunConflictException(`run has pending ask: ${request.runId}`, {
        runId: request.runId,
      });
    }
    await this.assertCapacity(request, thread, rec);
    try {
      return await this.executor.retry(request.orgId, request.runId);
    } catch (error) {
      await this.admission.release(request.orgId, request.runId);
      throw mapRetryError(request.runId, error);
    }
  }

  private async assertCapacity(
    request: RetryRunRequest,
    thread: { id: string; issueId?: string | null },
    rec: { parentRunId?: string; purpose?: string; agentId?: string },
  ): Promise<void> {
    if (rec.parentRunId !== undefined || rec.purpose === 'compact' || rec.agentId === undefined) {
      return;
    }
    const agent = await this.agents.findById(request.orgId, rec.agentId);
    if (!agent) {
      throw new ThreadValidationException('agent not found for run');
    }
    const decision = await this.admit.execute({
      orgId: request.orgId,
      runId: request.runId,
      agent,
      trigger:
        thread.issueId === undefined || thread.issueId === null
          ? { kind: 'chat', id: thread.id }
          : { kind: 'issue', id: thread.issueId },
    });
    if (decision.kind === 'queued') {
      throw new RunConflictException(retryRefusal(decision), { runId: request.runId });
    }
  }
}

function retryRefusal(decision: Extract<RunCapacityDecision, { kind: 'queued' }>): string {
  return (
    `retry refused, nothing started: ${decision.scope.kind} ${decision.scope.label} holds ` +
    `${decision.usage} of ${decision.limit} runs. A retry cannot queue itself — wait for a slot ` +
    'to free, or use issue_nudge to queue a fresh run.'
  );
}

function mapRetryError(runId: string, error: unknown): Error {
  const code = (error as { code?: string } | null)?.code;
  if (code === 'unknown_run') {
    return new RunNotFoundException(runId);
  }
  if (
    code === 'unknown_interrupt' ||
    code === 'already_resumed' ||
    code === 'run_terminal' ||
    code === 'lease_stale'
  ) {
    return new RunConflictException((error as Error).message, { runId });
  }
  return error instanceof Error ? error : new RunConflictException('retry failed', { runId });
}
