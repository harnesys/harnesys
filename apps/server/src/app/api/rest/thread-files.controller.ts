import { Body, BodyLimit, Controller, Get, Param, Put, Query, UseGuards } from '@harnesys/brix';
import {
  type ContentWriteBody,
  ContentWriteBodySchema,
  type ContentWriteResponse,
  type ThreadFilePathQuery,
  ThreadFilePathQuerySchema,
  type ThreadFilesQuery,
  ThreadFilesQuerySchema,
  type ThreadFilesTreeResponse,
} from '@harnesys/contracts';
import { ListThreadFilesUseCase } from '../../application/threads/list-thread-files.use-case.ts';
import { ReadThreadFileUseCase } from '../../application/threads/read-thread-file.use-case.ts';
import { WriteThreadFileUseCase } from '../../application/threads/write-thread-file.use-case.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { DeskReadGuard } from '../guards/desk-access.guard.ts';
import { OrgAccessGuard } from '../guards/org-access.guard.ts';
import { SessionPrincipal } from '../guards/session.guard.ts';

const THREAD_FILE_WRITE_BODY_LIMIT_BYTES = 4 * 1024 * 1024;

@UseGuards(OrgAccessGuard, DeskReadGuard)
@Controller('orgs/:orgId/threads/:threadId/files')
export class ThreadFilesController {
  constructor(
    private readonly list: ListThreadFilesUseCase,
    private readonly read: ReadThreadFileUseCase,
    private readonly write: WriteThreadFileUseCase,
  ) {}

  @Get()
  tree(
    @Param('orgId') orgId: string,
    @Param('threadId') threadId: string,
    @Query(ThreadFilesQuerySchema) query: ThreadFilesQuery,
    @SessionPrincipal() principal: Principal,
  ): Promise<ThreadFilesTreeResponse> {
    return this.list.execute({ orgId, threadId, subPath: query.subPath, principal });
  }

  @Get('content')
  async content(
    @Param('orgId') orgId: string,
    @Param('threadId') threadId: string,
    @Query(ThreadFilePathQuerySchema) query: ThreadFilePathQuery,
    @SessionPrincipal() principal: Principal,
  ): Promise<Response> {
    const { fileName, mediaType, bytes } = await this.read.execute({
      orgId,
      threadId,
      path: query.path,
      principal,
    });
    return new Response(new Uint8Array(bytes), {
      headers: {
        'Content-Type': mediaType,
        'Content-Disposition': `inline; filename="${encodeURIComponent(fileName)}"`,
      },
    });
  }

  @BodyLimit(THREAD_FILE_WRITE_BODY_LIMIT_BYTES)
  @Put('content')
  writeContent(
    @Param('orgId') orgId: string,
    @Param('threadId') threadId: string,
    @Query(ThreadFilePathQuerySchema) query: ThreadFilePathQuery,
    @Body(ContentWriteBodySchema) body: ContentWriteBody,
    @SessionPrincipal() principal: Principal,
  ): Promise<ContentWriteResponse> {
    return this.write.execute({
      orgId,
      threadId,
      path: query.path,
      content: body.content,
      encoding: body.encoding,
      principal,
    });
  }
}
