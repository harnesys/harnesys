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
  Query,
  UseGuards,
} from '@harnesys/brix';
import type {
  AddIssueCommentBody,
  AddIssueDependencyBody,
  AddIssueSourceAttachmentBody,
  CommitIssueBody,
  CreateIssueBody,
  CreateIssueResponse,
  CreateIssueWorktreeBody,
  GetIssueResponse,
  IssueAttachmentPublic,
  IssueNextQuery,
  IssueNudgeResponse,
  IssuePublic,
  IssueRouteResponse,
  WorkflowRun,
  ListIssueCommentsResponse,
  ListIssuesQuery,
  ListIssuesResponse,
  RepositoryWorktree,
  StartIssueWorkflowRunBody,
  UpdateIssueBody,
  UpdateIssueStatusBody,
  UpdateIssueStatusResponse,
} from '@harnesys/contracts';
import {
  AddIssueCommentBodySchema,
  AddIssueDependencyBodySchema,
  AddIssueSourceAttachmentBodySchema,
  CommitIssueBodySchema,
  CreateIssueBodySchema,
  CreateIssueWorktreeBodySchema,
  IssueNextQuerySchema,
  ListIssuesQuerySchema,
  StartIssueWorkflowRunBodySchema,
  UpdateIssueBodySchema,
  UpdateIssueStatusBodySchema,
} from '@harnesys/contracts';
import type { Context } from 'hono';
import { AddIssueCommentUseCase } from '../../application/issues/add-issue-comment.use-case.ts';
import { AddIssueDependencyUseCase } from '../../application/issues/add-issue-dependency.use-case.ts';
import { AddIssueSourceAttachmentUseCase } from '../../application/issues/add-issue-source-attachment.use-case.ts';
import { CreateIssueUseCase } from '../../application/issues/create-issue.use-case.ts';
import { CreateIssueWorktreeUseCase } from '../../application/issues/create-issue-worktree.use-case.ts';
import { DeleteIssueUseCase } from '../../application/issues/delete-issue.use-case.ts';
import { DeleteIssueAttachmentUseCase } from '../../application/issues/delete-issue-attachment.use-case.ts';
import { GetIssueUseCase } from '../../application/issues/get-issue.use-case.ts';
import { GetIssueAttachmentUseCase } from '../../application/issues/get-issue-attachment.use-case.ts';
import { IssueRouteUseCase } from '../../application/issues/issue-route.use-case.ts';
import { ListIssueCommentsUseCase } from '../../application/issues/list-issue-comments.use-case.ts';
import { ListIssuesUseCase } from '../../application/issues/list-issues.use-case.ts';
import { NudgeIssueUseCase } from '../../application/issues/nudge-issue.use-case.ts';
import { RemoveIssueDependencyUseCase } from '../../application/issues/remove-issue-dependency.use-case.ts';
import { SetIssueArchiveUseCase } from '../../application/issues/set-issue-archive.use-case.ts';
import { StartIssueWorkflowRunUseCase } from '../../application/issues/start-issue-workflow-run.use-case.ts';
import { UpdateIssueUseCase } from '../../application/issues/update-issue.use-case.ts';
import { UpdateIssueStatusUseCase } from '../../application/issues/update-issue-status.use-case.ts';
import { UploadIssueAttachmentUseCase } from '../../application/issues/upload-issue-attachment.use-case.ts';
import { authorize } from '../../domain/identity/authorize.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { IssueValidationException } from '../../domain/issue/issue.error.ts';
import { DeskReadGuard, DeskWriteGuard } from '../guards/desk-access.guard.ts';
import { OrgAccessGuard } from '../guards/org-access.guard.ts';
import { SessionPrincipal } from '../guards/session.guard.ts';
import { contentDisposition } from './content-disposition.ts';

@UseGuards(OrgAccessGuard, DeskReadGuard)
@Controller('orgs/:orgId/issues')
export class IssuesController {
  constructor(
    private readonly listIssues: ListIssuesUseCase,
    private readonly createIssue: CreateIssueUseCase,
    private readonly getIssue: GetIssueUseCase,
    private readonly updateIssue: UpdateIssueUseCase,
    private readonly updateStatus: UpdateIssueStatusUseCase,
    private readonly deleteIssue: DeleteIssueUseCase,
    private readonly setIssueArchive: SetIssueArchiveUseCase,
    private readonly listComments: ListIssueCommentsUseCase,
    private readonly addComment: AddIssueCommentUseCase,
    private readonly addDependency: AddIssueDependencyUseCase,
    private readonly removeDependency: RemoveIssueDependencyUseCase,
    private readonly uploadAttachment: UploadIssueAttachmentUseCase,
    private readonly addSourceAttachment: AddIssueSourceAttachmentUseCase,
    private readonly getAttachment: GetIssueAttachmentUseCase,
    private readonly deleteAttachment: DeleteIssueAttachmentUseCase,
    private readonly createIssueWorktree: CreateIssueWorktreeUseCase,
    private readonly nudgeIssue: NudgeIssueUseCase,
    private readonly issueRoute: IssueRouteUseCase,
    private readonly startIssueWorkflowRun: StartIssueWorkflowRunUseCase,
  ) {}

  @Get()
  async list(
    @Param('orgId') orgId: string,
    @Query(ListIssuesQuerySchema) query: ListIssuesQuery,
  ): Promise<ListIssuesResponse> {
    return this.listIssues.execute({
      orgId,
      boardId: query.boardId ?? null,
      includeArchived: query.includeArchived === 'true',
      ...(query.assigneeActorId === undefined ? {} : { assigneeActorId: query.assigneeActorId }),
      ...(query.assigneeKind === undefined ? {} : { assigneeKind: query.assigneeKind }),
    });
  }

  @UseGuards(DeskWriteGuard)
  @Post()
  @HttpCode(201)
  async create(
    @Param('orgId') orgId: string,
    @SessionPrincipal() principal: Principal,
    @Body(CreateIssueBodySchema) body: CreateIssueBody,
  ): Promise<CreateIssueResponse> {
    return this.createIssue.execute({ orgId, principal, body });
  }

  @UseGuards(DeskWriteGuard)
  @Post(':issueId/commit')
  async commit(
    @Param('orgId') orgId: string,
    @Param('issueId') issueId: string,
    @Body(CommitIssueBodySchema) body: CommitIssueBody,
  ): Promise<CreateIssueResponse> {
    return this.createIssue.commit({ orgId, issueId, statusKey: body.statusKey });
  }

  @Get(':issueId')
  get(
    @Param('orgId') orgId: string,
    @Param('issueId') issueId: string,
    @Query(IssueNextQuerySchema) query: IssueNextQuery,
  ): Promise<GetIssueResponse> {
    return this.getIssue.execute({
      orgId,
      issueId,
      ...(query.statusKey !== undefined ? { statusKey: query.statusKey } : {}),
    });
  }

  @Get(':issueId/route')
  route(
    @Param('orgId') orgId: string,
    @Param('issueId') issueId: string,
    @SessionPrincipal() principal: Principal,
  ): Promise<IssueRouteResponse> {
    return this.issueRoute.execute({
      orgId,
      issueId,
      includeCost: authorize(principal, 'org.update', { orgId }),
    });
  }

  @UseGuards(DeskWriteGuard)
  @Patch(':issueId')
  async update(
    @Param('orgId') orgId: string,
    @Param('issueId') issueId: string,
    @SessionPrincipal() principal: Principal,
    @Body(UpdateIssueBodySchema) body: UpdateIssueBody,
  ): Promise<{ issue: IssuePublic }> {
    return { issue: await this.updateIssue.execute({ orgId, issueId, principal, body }) };
  }

  @UseGuards(DeskWriteGuard)
  @Patch(':issueId/status')
  async updateIssueStatus(
    @Param('orgId') orgId: string,
    @Param('issueId') issueId: string,
    @SessionPrincipal() principal: Principal,
    @Body(UpdateIssueStatusBodySchema) body: UpdateIssueStatusBody,
  ): Promise<{ issue: UpdateIssueStatusResponse }> {
    return { issue: await this.updateStatus.execute({ orgId, issueId, principal, body }) };
  }

  @UseGuards(DeskWriteGuard)
  @Patch(':issueId/archive')
  async archive(
    @Param('orgId') orgId: string,
    @Param('issueId') issueId: string,
  ): Promise<{ issue: IssuePublic }> {
    return this.setIssueArchive.execute({ orgId, issueId, archived: true });
  }

  @UseGuards(DeskWriteGuard)
  @Patch(':issueId/unarchive')
  async unarchive(
    @Param('orgId') orgId: string,
    @Param('issueId') issueId: string,
  ): Promise<{ issue: IssuePublic }> {
    return this.setIssueArchive.execute({ orgId, issueId, archived: false });
  }

  @UseGuards(DeskWriteGuard)
  @Post(':issueId/nudge')
  async nudge(
    @Param('orgId') orgId: string,
    @Param('issueId') issueId: string,
    @SessionPrincipal() principal: Principal,
  ): Promise<IssueNudgeResponse> {
    return this.nudgeIssue.execute({ orgId, issueId, principal });
  }

  @UseGuards(DeskWriteGuard)
  @Post(':issueId/workflow-runs')
  @HttpCode(201)
  startWorkflowRun(
    @Param('orgId') orgId: string,
    @Param('issueId') issueId: string,
    @SessionPrincipal() principal: Principal,
    @Body(StartIssueWorkflowRunBodySchema) body: StartIssueWorkflowRunBody,
  ): Promise<{ run: WorkflowRun }> {
    return this.startIssueWorkflowRun.execute({ orgId, issueId, principal, body });
  }

  @UseGuards(DeskWriteGuard)
  @Post(':issueId/worktree')
  @HttpCode(201)
  createWorktree(
    @Param('orgId') orgId: string,
    @Param('issueId') issueId: string,
    @Body(CreateIssueWorktreeBodySchema) body: CreateIssueWorktreeBody,
  ): Promise<RepositoryWorktree> {
    return this.createIssueWorktree.execute({ orgId, issueId, body });
  }

  @UseGuards(DeskWriteGuard)
  @Delete(':issueId')
  @HttpCode(204)
  async remove(@Param('orgId') orgId: string, @Param('issueId') issueId: string): Promise<void> {
    await this.deleteIssue.execute({ orgId, issueId });
  }

  @Get(':issueId/comments')
  listIssueComments(
    @Param('orgId') orgId: string,
    @Param('issueId') issueId: string,
  ): Promise<ListIssueCommentsResponse> {
    return this.listComments.execute(orgId, issueId);
  }

  @UseGuards(DeskWriteGuard)
  @Post(':issueId/comments')
  @HttpCode(201)
  addIssueComment(
    @Param('orgId') orgId: string,
    @Param('issueId') issueId: string,
    @SessionPrincipal() principal: Principal,
    @Body(AddIssueCommentBodySchema) body: AddIssueCommentBody,
  ): Promise<ListIssueCommentsResponse> {
    return this.addComment.execute({ orgId, issueId, principal, body });
  }

  @UseGuards(DeskWriteGuard)
  @Post(':issueId/dependencies')
  @HttpCode(201)
  async addIssueDependency(
    @Param('orgId') orgId: string,
    @Param('issueId') issueId: string,
    @Body(AddIssueDependencyBodySchema) body: AddIssueDependencyBody,
  ): Promise<{ ok: true }> {
    await this.addDependency.execute({ orgId, issueId, body });
    return { ok: true };
  }

  @UseGuards(DeskWriteGuard)
  @Delete(':issueId/dependencies/:dependsOnIssueId')
  @HttpCode(204)
  async removeIssueDependency(
    @Param('orgId') orgId: string,
    @Param('issueId') issueId: string,
    @Param('dependsOnIssueId') dependsOnIssueId: string,
  ): Promise<void> {
    await this.removeDependency.execute({ orgId, issueId, dependsOnIssueId });
  }

  @Get(':issueId/attachments')
  async listAttachments(
    @Param('orgId') orgId: string,
    @Param('issueId') issueId: string,
  ): Promise<{ items: IssueAttachmentPublic[] }> {
    return { items: (await this.getIssue.execute({ orgId, issueId })).attachments };
  }

  @UseGuards(DeskWriteGuard)
  @Post(':issueId/attachments')
  @HttpCode(201)
  async upload(
    @Param('orgId') orgId: string,
    @Param('issueId') issueId: string,
    @Ctx() ctx: Context,
  ): Promise<IssueAttachmentPublic> {
    const body = await ctx.req.parseBody();
    const file = body.file;
    if (!(file instanceof File)) {
      throw new IssueValidationException('file required');
    }
    return this.uploadAttachment.execute({
      orgId,
      issueId,
      name: file.name || 'file',
      mediaType: file.type || 'application/octet-stream',
      bytes: new Uint8Array(await file.arrayBuffer()),
    });
  }

  @UseGuards(DeskWriteGuard)
  @Post(':issueId/attachments/source')
  @HttpCode(201)
  async addSource(
    @Param('orgId') orgId: string,
    @Param('issueId') issueId: string,
    @Body(AddIssueSourceAttachmentBodySchema) body: AddIssueSourceAttachmentBody,
  ): Promise<IssueAttachmentPublic> {
    return await this.addSourceAttachment.execute({ orgId, issueId, body });
  }

  @Get(':issueId/attachments/:attachmentId')
  async download(
    @Param('orgId') orgId: string,
    @Param('issueId') issueId: string,
    @Param('attachmentId') attachmentId: string,
  ): Promise<Response> {
    const content = await this.getAttachment.execute({ orgId, issueId, attachmentId });
    return new Response(new Uint8Array(content.bytes), {
      headers: {
        'Content-Type': content.mediaType || 'application/octet-stream',
        'Content-Disposition': contentDisposition(
          content.inline ? 'inline' : 'attachment',
          content.name,
        ),
      },
    });
  }

  @UseGuards(DeskWriteGuard)
  @Delete(':issueId/attachments/:attachmentId')
  @HttpCode(204)
  async removeAttachment(
    @Param('orgId') orgId: string,
    @Param('issueId') issueId: string,
    @Param('attachmentId') attachmentId: string,
  ): Promise<void> {
    await this.deleteAttachment.execute({ orgId, issueId, attachmentId });
  }
}
