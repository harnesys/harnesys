import { Injectable } from '@harnesys/brix';
import type { Principal } from '../../domain/identity/principal.ts';
import {
  type CompactThreadResult,
  LocalExecutorPort,
} from '../../domain/thread/local-executor.port.ts';
import { ThreadNotFoundException } from '../../domain/thread/thread.error.ts';
import { ThreadRepositoryPort } from '../../domain/thread/thread-repository.port.ts';
import { ThreadAccessService } from './thread-access.service.ts';

export interface CompactThreadRequest {
  orgId: string;
  threadId: string;
  principal?: Principal;
  signal?: AbortSignal;
  onRun?: (runId: string) => void;
}

@Injectable()
export class CompactThreadUseCase {
  constructor(
    private readonly executor: LocalExecutorPort,
    private readonly threads: ThreadRepositoryPort,
    private readonly access: ThreadAccessService,
  ) {}

  async execute(request: CompactThreadRequest): Promise<CompactThreadResult> {
    const thread = await this.threads.findById(request.orgId, request.threadId);
    if (!thread) {
      throw new ThreadNotFoundException(request.threadId);
    }
    if (request.principal) {
      await this.access.assertWrite(request.orgId, thread, request.principal);
    }
    return this.executor.compact(request.orgId, request.threadId, request.signal, request.onRun);
  }
}
