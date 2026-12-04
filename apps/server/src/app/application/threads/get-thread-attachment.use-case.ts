import { Injectable } from '@harnesys/brix';
import type { Principal } from '../../domain/identity/principal.ts';
import { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import type { AttachmentRecord } from '../../domain/thread/attachment.ts';
import { AttachmentRepositoryPort } from '../../domain/thread/attachment-repository.port.ts';
import { AttachmentStoragePort } from '../../domain/thread/attachment-storage.port.ts';
import {
  ThreadNotFoundException,
  ThreadValidationException,
} from '../../domain/thread/thread.error.ts';
import { ThreadRepositoryPort } from '../../domain/thread/thread-repository.port.ts';
import { ThreadAccessService } from './thread-access.service.ts';

export interface ReadThreadAttachmentRequest {
  orgId: string;
  threadId: string;
  attachmentId: string;
  principal: Principal;
}

export interface ThreadAttachmentPayload {
  meta: AttachmentRecord;
  fileName: string;
  bytes: Uint8Array;
}

@Injectable()
export class GetThreadAttachmentUseCase {
  constructor(
    private readonly attachments: AttachmentRepositoryPort,
    private readonly storage: AttachmentStoragePort,
    private readonly layout: HostFsLayoutPort,
    private readonly threads: ThreadRepositoryPort,
    private readonly access: ThreadAccessService,
  ) {}

  async execute(request: ReadThreadAttachmentRequest): Promise<ThreadAttachmentPayload> {
    const thread = await this.threads.findById(request.orgId, request.threadId);
    if (!thread) {
      throw new ThreadNotFoundException(request.threadId);
    }
    await this.access.assertRead(request.orgId, thread, request.principal);
    const meta = await this.attachments.findById(request.orgId, request.attachmentId);
    if (!meta || meta.threadId !== request.threadId || !meta.path) {
      throw new ThreadValidationException(`attachment not found: ${request.attachmentId}`);
    }
    const bytes = await this.storage.read(
      this.layout.threadDir(request.orgId, request.threadId),
      meta.path,
    );
    if (!bytes) {
      throw new ThreadValidationException(`attachment file missing: ${request.attachmentId}`);
    }
    return { meta, fileName: meta.name, bytes };
  }
}
