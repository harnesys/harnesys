import { Injectable } from '@harnesys/brix';
import type { ThreadDeleteImpact } from '@harnesys/contracts';
import type { Principal } from '../../domain/identity/principal.ts';
import { ThreadNotFoundException } from '../../domain/thread/thread.error.ts';
import { ThreadRepositoryPort } from '../../domain/thread/thread-repository.port.ts';
import { ThreadAccessService } from './thread-access.service.ts';
import { ThreadAutomationService } from './thread-automation.service.ts';

export interface ThreadDeleteImpactRequest {
  orgId: string;
  threadId: string;
  principal: Principal;
}

@Injectable()
export class ThreadDeleteImpactUseCase {
  constructor(
    private readonly threads: ThreadRepositoryPort,
    private readonly automations: ThreadAutomationService,
    private readonly access: ThreadAccessService,
  ) {}

  async execute(request: ThreadDeleteImpactRequest): Promise<ThreadDeleteImpact> {
    const thread = await this.threads.findById(request.orgId, request.threadId);
    if (!thread) {
      throw new ThreadNotFoundException(request.threadId);
    }
    await this.access.assertManage(request.orgId, thread, request.principal);
    const instances = await this.automations.activeForThread(request.orgId, request.threadId);
    return {
      automations: instances.map((instance) => ({
        instanceId: instance.id,
        label: instance.label,
        addonId: instance.addonId,
        triggerId: instance.triggerId,
      })),
    };
  }
}
