import { Injectable } from '@harnesys/brix';
import type { Principal } from '../../domain/identity/principal.ts';
import type { AttachmentRecord } from '../../domain/thread/attachment.ts';
import { AttachmentRepositoryPort } from '../../domain/thread/attachment-repository.port.ts';
import { ThreadNotFoundException } from '../../domain/thread/thread.error.ts';
import { ThreadRepositoryPort } from '../../domain/thread/thread-repository.port.ts';
import { ThreadAccessService } from './thread-access.service.ts';

@Injectable()
export class ListThreadAttachmentsUseCase {
  constructor(
    private readonly threads: ThreadRepositoryPort,
    private readonly attachments: AttachmentRepositoryPort,
    private readonly access: ThreadAccessService,
  ) {}

  async execute(
    orgId: string,
    threadId: string,
    principal: Principal,
  ): Promise<AttachmentRecord[]> {
    const thread = await this.threads.findById(orgId, threadId);
    if (!thread) {
      throw new ThreadNotFoundException(threadId);
    }
    await this.access.assertRead(orgId, thread, principal);
    return await this.attachments.listByThread(orgId, threadId);
  }
}
