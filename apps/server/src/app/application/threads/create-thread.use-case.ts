import { Injectable } from '@harnesys/brix';
import type { ThreadPublic } from '@harnesys/contracts';
import { collectInheritedEvents } from '../../domain/thread/fork-logs.ts';
import { LocalExecutorPort } from '../../domain/thread/local-executor.port.ts';
import {
  ThreadNotFoundException,
  ThreadValidationException,
} from '../../domain/thread/thread.error.ts';
import { ThreadRepositoryPort } from '../../domain/thread/thread-repository.port.ts';
import { assertPublicThreadKind, defaultKind } from './create-thread.helpers.ts';
import {
  type CreateThreadRequest,
  type ForkInfo,
  NO_FORK,
  ThreadCreationService,
} from './thread-creation.service.ts';

@Injectable()
export class CreateThreadUseCase {
  constructor(
    private readonly core: ThreadCreationService,
    private readonly threads: ThreadRepositoryPort,
    private readonly executor: LocalExecutorPort,
  ) {}

  async execute(request: CreateThreadRequest): Promise<ThreadPublic> {
    const kind = assertPublicThreadKind(request.body.kind ?? defaultKind(request.body));
    const fork = kind === 'direct' ? NO_FORK : await this.resolveFork(request, kind);
    return await this.core.execute(request, fork);
  }

  private async resolveFork(request: CreateThreadRequest, kind: string): Promise<ForkInfo> {
    let parentThreadId: string | null = null;
    let forkAt: string | null = null;
    let inheritedEventCount = 0;
    if (request.body.parentThreadId) {
      const parent = await this.threads.findById(request.orgId, request.body.parentThreadId);
      if (!parent) {
        throw new ThreadNotFoundException(request.body.parentThreadId);
      }
      if (parent.kind === 'group' || kind === 'group') {
        throw new ThreadValidationException('forking a group thread is not supported');
      }
      parentThreadId = parent.id;
      forkAt = request.body.forkAt?.trim() ? request.body.forkAt.trim() : null;
      if (forkAt) {
        const events = await this.executor.events(request.orgId);
        const inherited = await collectInheritedEvents(
          (threadId) => events.listByThread(threadId),
          (threadId) => this.threads.findById(request.orgId, threadId),
          parent,
        );
        inheritedEventCount = inherited.length;
      }
    } else if (request.body.forkAt?.trim()) {
      throw new ThreadValidationException('parent required for fork');
    }
    return { parentThreadId, forkAt, inheritedEventCount };
  }
}
