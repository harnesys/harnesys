import {
  Body,
  Controller,
  Ctx,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Put,
  Query,
  UseGuards,
  ValidationException,
} from '@harnesys/brix';
import type {
  CreateFeedBody,
  CreateFeedEntryBody,
  Feed,
  FeedAttachment,
  FeedCatalogResponse,
  FeedEntry,
  ListFeedEntriesQuery,
  ListFeedEntriesResponse,
  ListFeedsQuery,
  ListFeedsResponse,
  MarkFeedReadBody,
  MarkFeedReadResponse,
  UpdateFeedBody,
  UpdateFeedPreferencesBody,
} from '@harnesys/contracts';
import {
  CreateFeedBodySchema,
  CreateFeedEntryBodySchema,
  ListFeedEntriesQuerySchema,
  ListFeedsQuerySchema,
  MarkFeedReadBodySchema,
  UpdateFeedBodySchema,
  UpdateFeedPreferencesBodySchema,
} from '@harnesys/contracts';
import type { Context } from 'hono';
import { ActorDirectory } from '../../application/actors/actor-directory.ts';
import { CreateFeedUseCase } from '../../application/feeds/create-feed.use-case.ts';
import { CreateFeedEntryUseCase } from '../../application/feeds/create-feed-entry.use-case.ts';
import { DeleteFeedUseCase } from '../../application/feeds/delete-feed.use-case.ts';
import { DeleteFeedAttachmentUseCase } from '../../application/feeds/delete-feed-attachment.use-case.ts';
import { type FeedUserActor, resolveFeedUserActor } from '../../application/feeds/feed-access.ts';
import { GetFeedUseCase } from '../../application/feeds/get-feed.use-case.ts';
import { GetFeedAttachmentUseCase } from '../../application/feeds/get-feed-attachment.use-case.ts';
import { GetFeedCatalogUseCase } from '../../application/feeds/get-feed-catalog.use-case.ts';
import { ListFeedEntriesUseCase } from '../../application/feeds/list-feed-entries.use-case.ts';
import { ListFeedsUseCase } from '../../application/feeds/list-feeds.use-case.ts';
import { MarkFeedReadUseCase } from '../../application/feeds/mark-feed-read.use-case.ts';
import { SetFeedArchiveUseCase } from '../../application/feeds/set-feed-archive.use-case.ts';
import { UpdateFeedUseCase } from '../../application/feeds/update-feed.use-case.ts';
import { UpdateFeedPreferencesUseCase } from '../../application/feeds/update-feed-preferences.use-case.ts';
import { UploadFeedAttachmentUseCase } from '../../application/feeds/upload-feed-attachment.use-case.ts';
import type { UserPrincipal } from '../../domain/identity/principal.ts';
import { DeskReadGuard } from '../guards/desk-access.guard.ts';
import { OrgAccessGuard } from '../guards/org-access.guard.ts';
import { SessionPrincipal } from '../guards/session.guard.ts';
import { contentDisposition } from './content-disposition.ts';
import { canManageShared, canWrite, setFeedArchive } from './feeds.controller.helpers.ts';

@Controller('orgs/:orgId/feeds')
@UseGuards(OrgAccessGuard, DeskReadGuard)
export class FeedsController {
  constructor(
    private readonly actors: ActorDirectory,
    private readonly getCatalog: GetFeedCatalogUseCase,
    private readonly listFeeds: ListFeedsUseCase,
    private readonly getFeed: GetFeedUseCase,
    private readonly createFeed: CreateFeedUseCase,
    private readonly updateFeed: UpdateFeedUseCase,
    private readonly setFeedArchive: SetFeedArchiveUseCase,
    private readonly updateFeedPreferences: UpdateFeedPreferencesUseCase,
    private readonly deleteFeed: DeleteFeedUseCase,
    private readonly listEntries: ListFeedEntriesUseCase,
    private readonly createEntry: CreateFeedEntryUseCase,
    private readonly markFeedRead: MarkFeedReadUseCase,
    private readonly uploadAttachment: UploadFeedAttachmentUseCase,
    private readonly getAttachment: GetFeedAttachmentUseCase,
    private readonly deleteAttachment: DeleteFeedAttachmentUseCase,
  ) {}

  @Get('catalog')
  catalog(): FeedCatalogResponse {
    return this.getCatalog.execute();
  }

  @Get()
  async list(
    @Param('orgId') orgId: string,
    @SessionPrincipal() principal: UserPrincipal,
    @Query(ListFeedsQuerySchema) query: ListFeedsQuery,
  ): Promise<ListFeedsResponse> {
    const actor = await this.actorOf(principal, orgId);
    const items = await this.listFeeds.execute({
      orgId,
      actorId: actor.actorId,
      canWrite: canWrite(principal),
      canManageShared: canManageShared(principal),
      includeArchived: query.includeArchived === 'true',
    });
    return { items };
  }

  @Put('preferences')
  async preferences(
    @Param('orgId') orgId: string,
    @SessionPrincipal() principal: UserPrincipal,
    @Body(UpdateFeedPreferencesBodySchema) body: UpdateFeedPreferencesBody,
  ): Promise<ListFeedsResponse> {
    const actor = await this.actorOf(principal, orgId);
    const items = await this.updateFeedPreferences.execute({
      orgId,
      actorId: actor.actorId,
      canWrite: canWrite(principal),
      canManageShared: canManageShared(principal),
      body,
    });
    return { items };
  }

  @Post()
  @HttpCode(201)
  async create(
    @Param('orgId') orgId: string,
    @SessionPrincipal() principal: UserPrincipal,
    @Body(CreateFeedBodySchema) body: CreateFeedBody,
  ): Promise<Feed> {
    const actor = await this.actorOf(principal, orgId);
    return await this.createFeed.execute({
      orgId,
      actorId: actor.actorId,
      canWrite: canWrite(principal),
      canManageShared: canManageShared(principal),
      body,
    });
  }

  @Post('entries/:entryId/attachments')
  @HttpCode(201)
  async upload(
    @Param('orgId') orgId: string,
    @Param('entryId') entryId: string,
    @SessionPrincipal() principal: UserPrincipal,
    @Ctx() ctx: Context,
  ): Promise<FeedAttachment> {
    const actor = await this.actorOf(principal, orgId);
    const body = await ctx.req.parseBody();
    const file = body.file;
    if (!(file instanceof File)) {
      throw new ValidationException('file required');
    }
    const bytes = new Uint8Array(await file.arrayBuffer());
    return await this.uploadAttachment.execute({
      orgId,
      entryId,
      name: file.name || 'file',
      mediaType: file.type || 'application/octet-stream',
      bytes,
      actorId: actor.actorId,
      canWrite: canWrite(principal),
      canManageShared: canManageShared(principal),
    });
  }

  @Get('entries/:entryId/attachments/:attachmentId')
  async readAttachment(
    @Param('orgId') orgId: string,
    @Param('entryId') entryId: string,
    @Param('attachmentId') attachmentId: string,
    @SessionPrincipal() principal: UserPrincipal,
  ): Promise<Response> {
    const actor = await this.actorOf(principal, orgId);
    const content = await this.getAttachment.execute({
      orgId,
      entryId,
      attachmentId,
      actorId: actor.actorId,
    });
    return new Response(new Uint8Array(content.bytes), {
      headers: {
        'Content-Type': content.mediaType || 'application/octet-stream',
        'Content-Disposition': contentDisposition(
          content.meta.kind === 'image' ? 'inline' : 'attachment',
          content.name,
        ),
      },
    });
  }

  @Delete('entries/:entryId/attachments/:attachmentId')
  @HttpCode(204)
  async removeAttachment(
    @Param('orgId') orgId: string,
    @Param('entryId') entryId: string,
    @Param('attachmentId') attachmentId: string,
    @SessionPrincipal() principal: UserPrincipal,
  ): Promise<void> {
    const actor = await this.actorOf(principal, orgId);
    await this.deleteAttachment.execute({
      orgId,
      entryId,
      attachmentId,
      actorId: actor.actorId,
      canWrite: canWrite(principal),
      canManageShared: canManageShared(principal),
    });
  }

  @Get(':feedId/entries')
  async entries(
    @Param('orgId') orgId: string,
    @Param('feedId') feedId: string,
    @SessionPrincipal() principal: UserPrincipal,
    @Query(ListFeedEntriesQuerySchema) query: ListFeedEntriesQuery,
  ): Promise<ListFeedEntriesResponse> {
    const actor = await this.actorOf(principal, orgId);
    return await this.listEntries.execute({
      orgId,
      feedId,
      actorId: actor.actorId,
      query,
    });
  }

  @Post(':feedId/entries')
  @HttpCode(201)
  async createManualEntry(
    @Param('orgId') orgId: string,
    @Param('feedId') feedId: string,
    @SessionPrincipal() principal: UserPrincipal,
    @Body(CreateFeedEntryBodySchema) body: CreateFeedEntryBody,
  ): Promise<FeedEntry> {
    const actor = await this.actorOf(principal, orgId);
    return await this.createEntry.execute({
      orgId,
      feedId,
      actorId: actor.actorId,
      actorKind: 'user',
      actorLabel: actor.displayName,
      canWrite: canWrite(principal),
      body,
    });
  }

  @Post(':feedId/read')
  async markRead(
    @Param('orgId') orgId: string,
    @Param('feedId') feedId: string,
    @SessionPrincipal() principal: UserPrincipal,
    @Body(MarkFeedReadBodySchema) body: MarkFeedReadBody,
  ): Promise<MarkFeedReadResponse> {
    const actor = await this.actorOf(principal, orgId);
    return await this.markFeedRead.execute({
      orgId,
      feedId,
      actorId: actor.actorId,
      ...(body.entryId !== undefined ? { entryId: body.entryId } : {}),
    });
  }

  @Get(':feedId')
  async detail(
    @Param('orgId') orgId: string,
    @Param('feedId') feedId: string,
    @SessionPrincipal() principal: UserPrincipal,
  ): Promise<Feed> {
    const actor = await this.actorOf(principal, orgId);
    return await this.getFeed.execute({
      orgId,
      feedId,
      actorId: actor.actorId,
      canWrite: canWrite(principal),
      canManageShared: canManageShared(principal),
    });
  }

  @Patch(':feedId')
  async update(
    @Param('orgId') orgId: string,
    @Param('feedId') feedId: string,
    @SessionPrincipal() principal: UserPrincipal,
    @Body(UpdateFeedBodySchema) body: UpdateFeedBody,
  ): Promise<Feed> {
    const actor = await this.actorOf(principal, orgId);
    return await this.updateFeed.execute({
      orgId,
      feedId,
      actorId: actor.actorId,
      canWrite: canWrite(principal),
      canManageShared: canManageShared(principal),
      body,
    });
  }

  @Patch(':feedId/archive')
  archive(
    @Param('orgId') orgId: string,
    @Param('feedId') feedId: string,
    @SessionPrincipal() principal: UserPrincipal,
  ): Promise<Feed> {
    return setFeedArchive({
      useCase: this.setFeedArchive,
      actors: this.actors,
      orgId,
      feedId,
      principal,
      archived: true,
    });
  }
  @Patch(':feedId/unarchive')
  unarchive(
    @Param('orgId') orgId: string,
    @Param('feedId') feedId: string,
    @SessionPrincipal() principal: UserPrincipal,
  ): Promise<Feed> {
    return setFeedArchive({
      useCase: this.setFeedArchive,
      actors: this.actors,
      orgId,
      feedId,
      principal,
      archived: false,
    });
  }

  @Delete(':feedId')
  @HttpCode(204)
  async remove(
    @Param('orgId') orgId: string,
    @Param('feedId') feedId: string,
    @SessionPrincipal() principal: UserPrincipal,
  ): Promise<void> {
    const actor = await this.actorOf(principal, orgId);
    await this.deleteFeed.execute({
      orgId,
      feedId,
      actorId: actor.actorId,
      canWrite: canWrite(principal),
      canManageShared: canManageShared(principal),
    });
  }

  private async actorOf(principal: UserPrincipal, orgId: string): Promise<FeedUserActor> {
    return await resolveFeedUserActor(this.actors, orgId, principal.userId);
  }
}
