import { Injectable } from '@harnesys/brix';
import type { CancelRunResponse } from '@harnesys/contracts';
import type { Principal } from '../../domain/identity/principal.ts';
import { LocalExecutorPort } from '../../domain/thread/local-executor.port.ts';
import { ThreadNotFoundException } from '../../domain/thread/thread.error.ts';
import { ThreadRepositoryPort } from '../../domain/thread/thread-repository.port.ts';
import { RunCancellationService } from './run-cancellation.service.ts';
import { ThreadAccessService } from './thread-access.service.ts';

export interface CancelRunRequest {
  orgId: string;
  threadId: string;
  runId: string;
  principal?: Principal;
  reason?: string;
}

@Injectable()
export class CancelRunUseCase {
  constructor(
    private readonly threads: ThreadRepositoryPort,
    private readonly executor: LocalExecutorPort,
    private readonly cancellation: RunCancellationService,
    private readonly access: ThreadAccessService,
  ) {}

  async execute(request: CancelRunRequest): Promise<CancelRunResponse> {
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
      throw new ThreadNotFoundException(request.runId);
    }
    await this.cancellation.cancel(
      request.orgId,
      request.runId,
      request.reason ?? 'run cancelled by user',
    );
    return { ok: true };
  }
}
