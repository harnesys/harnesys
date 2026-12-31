import {
  Body,
  type BrixContext,
  Controller,
  Ctx,
  Delete,
  ForbiddenException,
  Get,
  Param,
  Post,
  UseGuards,
} from '@harnesys/brix';
import {
  type CreateRepositoryWorktreeBody,
  CreateRepositoryWorktreeBodySchema,
  type DeleteRepositoryWorktreeResponse,
  type ListRepositoryWorktreesResponse,
  type RepositoryWorktree,
  type SwitchWorktreeBranchBody,
  SwitchWorktreeBranchBodySchema,
  type SwitchWorktreeBranchResponse,
  type WorktreePreviewBody,
  WorktreePreviewBodySchema,
  type WorktreePreviewResponse,
} from '@harnesys/contracts';
import {
  NodeTicketAccess,
  ticketCredentialOf,
} from '../../application/identity/node-ticket-access.ts';
import { CreateRepositoryWorktreeUseCase } from '../../application/source/create-repository-worktree.use-case.ts';
import { DeleteRepositoryWorktreeUseCase } from '../../application/source/delete-repository-worktree.use-case.ts';
import { ListRepositoryWorktreesUseCase } from '../../application/source/list-repository-worktrees.use-case.ts';
import { PreviewRepositoryWorktreeUseCase } from '../../application/source/preview-repository-worktree.use-case.ts';
import { SwitchWorktreeBranchUseCase } from '../../application/source/switch-worktree-branch.use-case.ts';
import { authorize } from '../../domain/identity/authorize.ts';
import { OrgAccessOrTicketGuard } from '../guards/org-access-or-ticket.guard.ts';
import { SourceReadGuard, SourceWriteGuard } from '../guards/org-capability.guard.ts';
import { sessionPrincipalOf } from '../guards/session.guard.ts';

@UseGuards(OrgAccessOrTicketGuard)
@Controller('orgs/:orgId/sources/:sourceId/worktrees')
export class SourceWorktreesController {
  constructor(
    private readonly listWorktrees: ListRepositoryWorktreesUseCase,
    private readonly createWorktree: CreateRepositoryWorktreeUseCase,
    private readonly deleteWorktree: DeleteRepositoryWorktreeUseCase,
    private readonly previewWorktree: PreviewRepositoryWorktreeUseCase,
    private readonly switchBranch: SwitchWorktreeBranchUseCase,
    private readonly tickets: NodeTicketAccess,
  ) {}

  @UseGuards(SourceReadGuard)
  @Get()
  list(
    @Param('orgId') orgId: string,
    @Param('sourceId') sourceId: string,
  ): Promise<ListRepositoryWorktreesResponse> {
    return this.listWorktrees.execute({ orgId, sourceId });
  }

  @UseGuards(SourceWriteGuard)
  @Post()
  create(
    @Param('orgId') orgId: string,
    @Param('sourceId') sourceId: string,
    @Body(CreateRepositoryWorktreeBodySchema) body: CreateRepositoryWorktreeBody,
  ): Promise<RepositoryWorktree> {
    return this.createWorktree.execute({
      orgId,
      sourceId,
      hostId: body.hostId,
      operationId: body.operationId,
      branch: body.branch,
      createBranch: body.createBranch,
      from: body.from,
    });
  }

  @Post('preview')
  async preview(
    @Param('orgId') orgId: string,
    @Param('sourceId') sourceId: string,
    @Body(WorktreePreviewBodySchema) body: WorktreePreviewBody,
    @Ctx() ctx: BrixContext,
  ): Promise<WorktreePreviewResponse> {
    await this.authorizeSessionOrTicket(ctx, orgId, 'source.read');
    return this.previewWorktree.execute({
      orgId,
      sourceId,
      hostId: body.hostId,
      branch: body.branch,
    });
  }

  @Post(':worktreeId/switch')
  async switchWorktree(
    @Param('orgId') orgId: string,
    @Param('sourceId') sourceId: string,
    @Param('worktreeId') worktreeId: string,
    @Body(SwitchWorktreeBranchBodySchema) body: SwitchWorktreeBranchBody,
    @Ctx() ctx: BrixContext,
  ): Promise<SwitchWorktreeBranchResponse> {
    await this.authorizeSessionOrTicket(ctx, orgId, 'source.write');
    return this.switchBranch.execute({
      orgId,
      sourceId,
      worktreeId,
      branch: body.branch,
      ...(body.createFrom ? { createFrom: body.createFrom } : {}),
      ...(body.track ? { track: body.track } : {}),
      ...(body.detach ? { detach: body.detach } : {}),
      ...(body.releaseIssue ? { releaseIssue: body.releaseIssue } : {}),
    });
  }

  @UseGuards(SourceWriteGuard)
  @Delete(':worktreeId')
  remove(
    @Param('orgId') orgId: string,
    @Param('sourceId') sourceId: string,
    @Param('worktreeId') worktreeId: string,
  ): Promise<DeleteRepositoryWorktreeResponse> {
    return this.deleteWorktree.execute({ orgId, sourceId, worktreeId });
  }
  private async authorizeSessionOrTicket(
    ctx: BrixContext,
    orgId: string,
    capability: 'source.read' | 'source.write',
  ): Promise<void> {
    const ticket = ticketCredentialOf(ctx.req.raw);
    if (ticket) {
      const verified = await this.tickets.verify({
        ticket,
        orgId,
        requiredActions: [capability],
      });
      this.tickets.consume(verified);
      return;
    }
    const principal = sessionPrincipalOf(ctx);
    if (!principal || !authorize(principal, capability, { orgId })) {
      throw new ForbiddenException(`${capability} capability is required`);
    }
  }
}
