import { Injectable } from '@harnesys/brix';
import { TriggerInstanceRepositoryPort } from '../../domain/addons/ports/trigger-instance-repository.port.ts';
import { AgentSemanticStorePort } from '../../domain/agent/agent-memory.port.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import { AttachmentStoragePort } from '../../domain/thread/attachment-storage.port.ts';
import { LocalExecutorPort } from '../../domain/thread/local-executor.port.ts';
import { ThreadNotFoundException } from '../../domain/thread/thread.error.ts';
import { ThreadRepositoryPort } from '../../domain/thread/thread-repository.port.ts';
import { ThreadAccessService } from './thread-access.service.ts';
import { ThreadAudienceResolver } from './thread-audience.resolver.ts';
import { triggerInstanceThreadId } from './trigger-thread-binding.ts';

export interface DeleteThreadRequest {
  orgId: string;
  threadId: string;
  principal?: Principal;
}

@Injectable()
export class DeleteThreadUseCase {
  constructor(
    private readonly threads: ThreadRepositoryPort,
    private readonly storage: AttachmentStoragePort,
    private readonly layout: HostFsLayoutPort,
    private readonly executor: LocalExecutorPort,
    private readonly triggerInstances: TriggerInstanceRepositoryPort,
    private readonly semantic: AgentSemanticStorePort,
    private readonly access: ThreadAccessService,
    private readonly audience: ThreadAudienceResolver,
  ) {}

  async execute(request: DeleteThreadRequest): Promise<void> {
    const thread = await this.threads.findById(request.orgId, request.threadId);
    if (!thread) {
      throw new ThreadNotFoundException(request.threadId);
    }
    if (request.principal) {
      await this.access.assertManage(request.orgId, thread, request.principal);
    }
    await this.cancelActiveRun(request.orgId, request.threadId);
    await this.disableThreadTriggers(request.orgId, request.threadId);
    await this.threads.delete(request.orgId, request.threadId);
    await this.semantic.removeThreadFacts(request.orgId, request.threadId);
    await this.storage.removeThread(this.layout.threadDir(request.orgId, request.threadId));
    this.audience.invalidate(request.orgId, request.threadId);
  }

  async deleteByIssue(orgId: string, issueId: string): Promise<void> {
    for (const thread of await this.threads.listByIssue(orgId, issueId)) {
      try {
        await this.execute({ orgId, threadId: thread.id });
      } catch (error) {
        if (!(error instanceof ThreadNotFoundException)) {
          throw error;
        }
      }
    }
  }

  private async disableThreadTriggers(orgId: string, threadId: string): Promise<void> {
    for (const instance of await this.triggerInstances.list(orgId)) {
      if (triggerInstanceThreadId(instance) === threadId && instance.enabled) {
        await this.triggerInstances.update(orgId, instance.id, { enabled: false });
      }
    }
  }

  private async cancelActiveRun(orgId: string, threadId: string): Promise<void> {
    try {
      const lifecycle = await this.executor.lifecycle(orgId);
      const active = await lifecycle.activeByThread(threadId);
      if (active) {
        await this.executor.cancel(orgId, active.runId);
      }
    } catch {
      // best-effort: deletion must proceed even if the run is already gone
    }
  }
}
