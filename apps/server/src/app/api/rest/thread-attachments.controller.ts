import { BodyLimit, Controller, Ctx, Get, HttpCode, Param, Post, UseGuards } from '@harnesys/brix';
import type { ListThreadAttachmentsResponse, ThreadAttachment } from '@harnesys/contracts';
import type { Context } from 'hono';
import { GetThreadAttachmentUseCase } from '../../application/threads/get-thread-attachment.use-case.ts';
import { ListThreadAttachmentsUseCase } from '../../application/threads/list-thread-attachments.use-case.ts';
import { UploadThreadAttachmentUseCase } from '../../application/threads/upload-thread-attachment.use-case.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { type AttachmentRecord, MAX_ATTACHMENT_BYTES } from '../../domain/thread/attachment.ts';
import { ThreadValidationException } from '../../domain/thread/thread.error.ts';
import { DeskReadGuard } from '../guards/desk-access.guard.ts';
import { OrgAccessGuard } from '../guards/org-access.guard.ts';
import { SessionPrincipal } from '../guards/session.guard.ts';
import { OrgIdFromRequest, OrgIdHeader } from '../org-id.ts';
import { contentDisposition } from './content-disposition.ts';

const THREAD_ATTACHMENT_UPLOAD_BODY_LIMIT_BYTES = MAX_ATTACHMENT_BYTES + 1024 * 1024;

@UseGuards(OrgAccessGuard, DeskReadGuard)
@Controller('threads')
export class ThreadAttachmentsController {
  constructor(
    private readonly upload: UploadThreadAttachmentUseCase,
    private readonly list: ListThreadAttachmentsUseCase,
    private readonly get: GetThreadAttachmentUseCase,
  ) {}

  @Get(':threadId/attachments')
  async listAttachments(
    @OrgIdHeader() orgId: string,
    @Param('threadId') threadId: string,
    @SessionPrincipal() principal: Principal,
  ): Promise<ListThreadAttachmentsResponse> {
    return { items: (await this.list.execute(orgId, threadId, principal)).map(toDto) };
  }

  @BodyLimit(THREAD_ATTACHMENT_UPLOAD_BODY_LIMIT_BYTES)
  @Post(':threadId/attachments')
  @HttpCode(201)
  async uploadAttachment(
    @OrgIdHeader() orgId: string,
    @Param('threadId') threadId: string,
    @SessionPrincipal() principal: Principal,
    @Ctx() ctx: Context,
  ): Promise<ThreadAttachment> {
    const body = await ctx.req.parseBody();
    const file = body.file;
    if (!(file instanceof File)) {
      throw new ThreadValidationException('file required');
    }
    const bytes = new Uint8Array(await file.arrayBuffer());
    const meta = await this.upload.execute({
      orgId,
      threadId,
      name: file.name || 'file',
      mediaType: file.type || 'application/octet-stream',
      bytes,
      principal,
    });
    return toDto(meta);
  }

  @Get(':threadId/attachments/:attachmentId')
  async readAttachment(
    @OrgIdFromRequest() orgId: string,
    @Param('threadId') threadId: string,
    @Param('attachmentId') attachmentId: string,
    @SessionPrincipal() principal: Principal,
  ): Promise<Response> {
    const { meta, fileName, bytes } = await this.get.execute({
      orgId,
      threadId,
      attachmentId,
      principal,
    });
    const disposition = contentDisposition(
      meta.kind === 'file' ? 'attachment' : 'inline',
      fileName,
    );
    return new Response(new Uint8Array(bytes), {
      headers: {
        'Content-Type': meta.mediaType || 'application/octet-stream',
        'Content-Disposition': disposition,
      },
    });
  }
}

function toDto(meta: AttachmentRecord): ThreadAttachment {
  return {
    id: meta.id,
    kind: meta.kind,
    name: meta.name,
    mediaType: meta.mediaType,
    path: meta.path,
    sizeBytes: meta.sizeBytes,
    createdAt: meta.createdAt,
  };
}
