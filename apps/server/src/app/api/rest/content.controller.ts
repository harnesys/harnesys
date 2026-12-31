import {
  Body,
  BodyLimit,
  type BrixContext,
  Controller,
  Ctx,
  Delete,
  Get,
  HttpCode,
  Param,
  Post,
  Put,
  Query,
  UseGuards,
} from '@harnesys/brix';
import {
  type ContentCopyBody,
  ContentCopyBodySchema,
  type ContentCopyResponse,
  type ContentDuplicateResponse,
  type ContentImportBody,
  ContentImportBodySchema,
  type ContentImportResponse,
  type ContentMkdirBody,
  ContentMkdirBodySchema,
  type ContentMoveBody,
  ContentMoveBodySchema,
  type ContentMoveResponse,
  type ContentPathQuery,
  ContentPathQuerySchema,
  type ContentReadMeta,
  type ContentStat,
  type ContentTreeResponse,
  type ContentWriteBody,
  ContentWriteBodySchema,
  type ContentWriteResponse,
} from '@harnesys/contracts';
import { getConnInfo } from 'hono/bun';
import { CopyPathsUseCase } from '../../application/content/copy-paths.use-case.ts';
import { DownloadPathUseCase } from '../../application/content/download-path.use-case.ts';
import { DuplicatePathUseCase } from '../../application/content/duplicate-path.use-case.ts';
import { ImportPathsUseCase } from '../../application/content/import-paths.use-case.ts';
import { ListTreeUseCase } from '../../application/content/list-tree.use-case.ts';
import { MkdirUseCase } from '../../application/content/mkdir.use-case.ts';
import { MovePathsUseCase } from '../../application/content/move-paths.use-case.ts';
import { ReadFileUseCase } from '../../application/content/read-file.use-case.ts';
import { RemovePathUseCase } from '../../application/content/remove-path.use-case.ts';
import { RevealPathUseCase } from '../../application/content/reveal-path.use-case.ts';
import { StatPathUseCase } from '../../application/content/stat-path.use-case.ts';
import { WriteFileUseCase } from '../../application/content/write-file.use-case.ts';
import { type Principal } from '../../domain/identity/principal.ts';
import { OrgAccessGuard } from '../guards/org-access.guard.ts';
import { SourceReadGuard, SourceWriteGuard } from '../guards/org-capability.guard.ts';
import { SessionPrincipal } from '../guards/session.guard.ts';
import { IfMatchHeader } from '../surface-host.ts';

const CONTENT_WRITE_BODY_LIMIT_BYTES = 4 * 1024 * 1024;
const LOOPBACK_ADDRESSES = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

function isDirectLoopback(ctx: BrixContext): boolean {
  if (ctx.req.raw.headers.has('x-forwarded-for') || ctx.req.raw.headers.has('forwarded')) {
    return false;
  }
  try {
    const address = getConnInfo(ctx).remote.address;
    return typeof address === 'string' && LOOPBACK_ADDRESSES.has(address);
  } catch {
    return false;
  }
}

@UseGuards(OrgAccessGuard, SourceReadGuard)
@Controller('orgs/:orgId/sources/:sourceId/content')
export class ContentController {
  constructor(
    private readonly listTree: ListTreeUseCase,
    private readonly readFile: ReadFileUseCase,
    private readonly writeFile: WriteFileUseCase,
    private readonly mkdir: MkdirUseCase,
    private readonly removePath: RemovePathUseCase,
    private readonly movePaths: MovePathsUseCase,
    private readonly copyPaths: CopyPathsUseCase,
    private readonly importPaths: ImportPathsUseCase,
    private readonly statPath: StatPathUseCase,
    private readonly duplicatePath: DuplicatePathUseCase,
    private readonly revealPath: RevealPathUseCase,
    private readonly downloadPath: DownloadPathUseCase,
  ) {}

  @Get('tree')
  tree(
    @Param('orgId') orgId: string,
    @Param('sourceId') sourceId: string,
    @Query(ContentPathQuerySchema) query: ContentPathQuery,
  ): Promise<ContentTreeResponse> {
    return this.listTree.execute({
      orgId,
      sourceId,
      path: query.path,
      worktreeId: query.worktreeId,
      includeIgnored: query.includeIgnored === 'true',
      depth: query.depth,
    });
  }

  @Get('read')
  async read(
    @Param('orgId') orgId: string,
    @Param('sourceId') sourceId: string,
    @Query(ContentPathQuerySchema) query: ContentPathQuery,
  ): Promise<Response> {
    const result = await this.readFile.execute({
      orgId,
      sourceId,
      path: query.path,
      worktreeId: query.worktreeId,
    });
    return jsonWithEtag(result, result.etag);
  }

  @UseGuards(SourceWriteGuard)
  @BodyLimit(CONTENT_WRITE_BODY_LIMIT_BYTES)
  @Put('write')
  write(
    @Param('orgId') orgId: string,
    @Param('sourceId') sourceId: string,
    @Query(ContentPathQuerySchema) query: ContentPathQuery,
    @Body(ContentWriteBodySchema) body: ContentWriteBody,
    @IfMatchHeader() ifMatch: string | null,
  ): Promise<ContentWriteResponse> {
    return this.writeFile.execute({
      orgId,
      sourceId,
      path: query.path,
      content: body.content,
      encoding: body.encoding,
      ifMatch,
      createOnly: body.createOnly,
      worktreeId: query.worktreeId,
    });
  }

  @UseGuards(SourceWriteGuard)
  @Post('mkdir')
  @HttpCode(204)
  createDir(
    @Param('orgId') orgId: string,
    @Param('sourceId') sourceId: string,
    @Body(ContentMkdirBodySchema) body: ContentMkdirBody,
  ): Promise<void> {
    return this.mkdir.execute({ orgId, sourceId, path: body.path, worktreeId: body.worktreeId });
  }

  @UseGuards(SourceWriteGuard)
  @Delete('remove')
  @HttpCode(204)
  remove(
    @Param('orgId') orgId: string,
    @Param('sourceId') sourceId: string,
    @Query(ContentPathQuerySchema) query: ContentPathQuery,
  ): Promise<void> {
    return this.removePath.execute({
      orgId,
      sourceId,
      path: query.path,
      worktreeId: query.worktreeId,
    });
  }

  @UseGuards(SourceWriteGuard)
  @Post('move')
  move(
    @Param('orgId') orgId: string,
    @Param('sourceId') sourceId: string,
    @Body(ContentMoveBodySchema) body: ContentMoveBody,
  ): Promise<ContentMoveResponse> {
    return this.movePaths.execute({
      orgId,
      sourceId,
      items: body.items,
      worktreeId: body.worktreeId,
      overwrite: body.overwrite,
    });
  }

  @UseGuards(SourceWriteGuard)
  @Post('copy')
  copy(
    @Param('orgId') orgId: string,
    @Param('sourceId') sourceId: string,
    @Body(ContentCopyBodySchema) body: ContentCopyBody,
  ): Promise<ContentCopyResponse> {
    return this.copyPaths.execute({
      orgId,
      sourceId,
      items: body.items,
      worktreeId: body.worktreeId,
    });
  }

  @UseGuards(SourceWriteGuard)
  @Post('import')
  importFromClipboard(
    @Param('orgId') orgId: string,
    @Param('sourceId') sourceId: string,
    @Body(ContentImportBodySchema) body: ContentImportBody,
    @SessionPrincipal() principal: Principal,
    @Ctx() ctx: BrixContext,
  ): Promise<ContentImportResponse> {
    return this.importPaths.execute({
      orgId,
      sourceId,
      items: body.items,
      worktreeId: body.worktreeId,
      principal,
      isLoopback: isDirectLoopback(ctx),
    });
  }

  @Get('stat')
  stat(
    @Param('orgId') orgId: string,
    @Param('sourceId') sourceId: string,
    @Query(ContentPathQuerySchema) query: ContentPathQuery,
  ): Promise<ContentStat> {
    return this.statPath.execute({
      orgId,
      sourceId,
      path: query.path,
      worktreeId: query.worktreeId,
    });
  }

  @UseGuards(SourceWriteGuard)
  @Post('duplicate')
  async duplicate(
    @Param('orgId') orgId: string,
    @Param('sourceId') sourceId: string,
    @Body(ContentMkdirBodySchema) body: ContentMkdirBody,
  ): Promise<ContentDuplicateResponse> {
    const stat = await this.duplicatePath.execute({
      orgId,
      sourceId,
      path: body.path,
      worktreeId: body.worktreeId,
    });
    return { path: stat.path };
  }

  @Post('reveal')
  @HttpCode(204)
  reveal(
    @Param('orgId') orgId: string,
    @Param('sourceId') sourceId: string,
    @Body(ContentMkdirBodySchema) body: ContentMkdirBody,
  ): Promise<void> {
    return this.revealPath.execute({
      orgId,
      sourceId,
      path: body.path,
      worktreeId: body.worktreeId,
    });
  }

  @Get('download')
  async download(
    @Param('orgId') orgId: string,
    @Param('sourceId') sourceId: string,
    @Query(ContentPathQuerySchema) query: ContentPathQuery,
  ): Promise<Response> {
    const result = await this.downloadPath.execute({
      orgId,
      sourceId,
      path: query.path,
      worktreeId: query.worktreeId,
    });
    const contentType = result.name.endsWith('.zip')
      ? 'application/zip'
      : 'application/octet-stream';
    return new Response(Buffer.from(result.bytes), {
      status: 200,
      headers: {
        'Content-Type': contentType,
        'Content-Disposition': `attachment; filename="${encodeURIComponent(result.name)}"`,
      },
    });
  }
}

function jsonWithEtag(body: ContentReadMeta, etag: string): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: {
      'Content-Type': 'application/json',
      ETag: etag,
    },
  });
}
