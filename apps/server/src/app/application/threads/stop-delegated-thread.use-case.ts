import { Injectable } from '@harnesys/brix';
import type { CancelRunResponse } from '@harnesys/contracts';
import type { Principal } from '../../domain/identity/principal.ts';
import { LocalExecutorPort } from '../../domain/thread/local-executor.port.ts';
import {
  ThreadNotFoundException,
  ThreadValidationException,
} from '../../domain/thread/thread.error.ts';
import { SUBAGENT_THREAD_KIND } from '../../domain/thread/thread.ts';
import { ThreadRepositoryPort } from '../../domain/thread/thread-repository.port.ts';
import { ThreadAccessService } from './thread-access.service.ts';

export interface StopDelegatedThreadRequest {
  orgId: string;
  threadId: string;
  delegateThreadId: string;
  principal?: Principal;
}

@Injectable()
export class StopDelegatedThreadUseCase {
  constructor(
    private readonly threads: ThreadRepositoryPort,
    private readonly executor: LocalExecutorPort,
    private readonly access: ThreadAccessService,
  ) {}

  async execute(request: StopDelegatedThreadRequest): Promise<CancelRunResponse> {
    const parent = await this.threads.findById(request.orgId, request.threadId);
    if (!parent) {
      throw new ThreadNotFoundException(request.threadId);
    }
    if (request.principal) {
      await this.access.assertWrite(request.orgId, parent, request.principal);
    }
    const child = await this.threads.findById(request.orgId, request.delegateThreadId);
    if (!child || child.kind !== SUBAGENT_THREAD_KIND || child.parentThreadId !== parent.id) {
      throw new ThreadNotFoundException(request.delegateThreadId);
    }
    const stopped = await this.executor.stopDelegatedThread(request.orgId, parent.id, child.id);
    if (!stopped) {
      const active = await this.executor
        .lifecycle(request.orgId)
        .then((lifecycle) => lifecycle.activeByThread(child.id))
        .catch(() => null);
      if (active !== null) {
        throw new ThreadValidationException(
          `delegated thread ${child.id} has no active run to stop`,
        );
      }
    }
    return { ok: true };
  }
}
