import { Injectable } from '@harnesys/brix';
import type { ThreadSummary, UpdateThreadMetaBody } from '@harnesys/contracts';
import type { Principal } from '../../domain/identity/principal.ts';
import { ThreadNotFoundException } from '../../domain/thread/thread.error.ts';
import { ThreadRepositoryPort } from '../../domain/thread/thread-repository.port.ts';
import { ThreadAccessService } from './thread-access.service.ts';
import { ThreadBroadcastNotifier } from './thread-broadcast.notifier.ts';
import { ThreadSummaryAssembler } from './thread-summary.assembler.ts';

export interface UpdateThreadMetaRequest {
  orgId: string;
  threadId: string;
  body: UpdateThreadMetaBody;
  principal?: Principal;
}

function applyMetadataUpdate(
  current: Record<string, unknown>,
  body: UpdateThreadMetaBody,
): Record<string, unknown> {
  const metadata = { ...current };
  if (body.icon !== undefined) {
    if (body.icon === null) {
      delete metadata.icon;
    } else {
      metadata.icon = body.icon;
    }
  }
  if (body.color !== undefined) {
    if (body.color === null) {
      delete metadata.color;
    } else {
      metadata.color = body.color;
    }
  }
  if (body.runMode !== undefined) {
    metadata.runMode = body.runMode;
  }
  return metadata;
}

@Injectable()
export class UpdateThreadMetaUseCase {
  constructor(
    private readonly threads: ThreadRepositoryPort,
    private readonly assembler: ThreadSummaryAssembler,
    private readonly access: ThreadAccessService,
    private readonly notifier: ThreadBroadcastNotifier,
  ) {}

  async execute(request: UpdateThreadMetaRequest): Promise<ThreadSummary> {
    const thread = await this.threads.findById(request.orgId, request.threadId);
    if (!thread) {
      throw new ThreadNotFoundException(request.threadId);
    }
    if (request.principal) {
      await this.access.assertWrite(request.orgId, thread, request.principal);
    }
    const { title } = request.body;
    const touchesMeta =
      request.body.icon !== undefined ||
      request.body.color !== undefined ||
      request.body.runMode !== undefined;
    const _updated = await this.threads.patch(request.orgId, thread.id, {
      ...(title !== undefined ? { title } : {}),
      ...(touchesMeta ? { metadata: applyMetadataUpdate(thread.metadata, request.body) } : {}),
    });
    const summary = await this.assembler.execute({
      orgId: request.orgId,
      thread: (await this.threads.findById(request.orgId, thread.id)) ?? thread,
    });
    await this.notifier.publishSummary(request.orgId, summary);
    return summary;
  }
}
