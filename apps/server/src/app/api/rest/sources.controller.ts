import {
  Body,
  type BrixContext,
  Controller,
  Ctx,
  Delete,
  ForbiddenException,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@harnesys/brix';
import {
  type AttachGitBody,
  AttachGitBodySchema,
  type AttachSshSourceBody,
  AttachSshSourceBodySchema,
  type DeleteGitBranchBody,
  DeleteGitBranchBodySchema,
  type DetachSourceBody,
  DetachSourceBodySchema,
  type GitHostQuery,
  GitHostQuerySchema,
  type RefreshGitSourceBody,
  RefreshGitSourceBodySchema,
  type RelocateSourceBody,
  RelocateSourceBodySchema,
  type RenameSourceBody,
  RenameSourceBodySchema,
  type SetSourceVisibilityBody,
  SetSourceVisibilityBodySchema,
  type Source,
  type SourceDestinationDefaultQuery,
  SourceDestinationDefaultQuerySchema,
  type SourceDestinationDefaultResponse,
  type SourceHostStatusResponse,
  type SourceLocationQuery,
  SourceLocationQuerySchema,
  type SourceLocationResponse,
  type SourcesListResponse,
} from '@harnesys/contracts';
import {
  NodeTicketAccess,
  ticketCredentialOf,
} from '../../application/identity/node-ticket-access.ts';
import { AttachGitUseCase } from '../../application/source/attach-git.use-case.ts';
import { AttachSshSourceUseCase } from '../../application/source/attach-ssh-source.use-case.ts';
import { DeleteGitBranchUseCase } from '../../application/source/delete-git-branch.use-case.ts';
import { DetachSourceUseCase } from '../../application/source/detach-source.use-case.ts';
import { GetSourceUseCase } from '../../application/source/get-source.use-case.ts';
import { GetSourceHostStatusUseCase } from '../../application/source/get-source-host-status.use-case.ts';
import { GetSourceLocationUseCase } from '../../application/source/get-source-location.use-case.ts';
import {
  type ListGitBranchesResult,
  ListGitBranchesUseCase,
} from '../../application/source/list-git-branches.use-case.ts';
import { ListSourcesUseCase } from '../../application/source/list-sources.use-case.ts';
import { RefreshGitSourceUseCase } from '../../application/source/refresh-git-source.use-case.ts';
import type { RelocateSourceResult } from '../../application/source/relocate-source.use-case.ts';
import { RelocateSourceUseCase } from '../../application/source/relocate-source.use-case.ts';
import { RenameSourceUseCase } from '../../application/source/rename-source.use-case.ts';
import { SetDefaultSourceUseCase } from '../../application/source/set-default-source.use-case.ts';
import { SetSourceVisibilityUseCase } from '../../application/source/set-source-visibility.use-case.ts';
import { GetSourceDestinationDefaultUseCase } from '../../application/source/source-destination-default.use-case.ts';
import { authorize } from '../../domain/identity/authorize.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { OrgAccessOrTicketGuard } from '../guards/org-access-or-ticket.guard.ts';
import { SourceReadGuard, SourceWriteGuard } from '../guards/org-capability.guard.ts';
import { SessionPrincipal, sessionPrincipalOf } from '../guards/session.guard.ts';
import { SurfaceHostIdHeader } from '../surface-host.ts';

@UseGuards(OrgAccessOrTicketGuard)
@Controller('orgs/:orgId/sources')
export class SourcesController {
  constructor(
    private readonly listSources: ListSourcesUseCase,
    private readonly getSource: GetSourceUseCase,
    private readonly getSourceHostStatus: GetSourceHostStatusUseCase,
    private readonly getSourceLocation: GetSourceLocationUseCase,
    private readonly destinationDefault: GetSourceDestinationDefaultUseCase,
    private readonly attachGit: AttachGitUseCase,
    private readonly attachSsh: AttachSshSourceUseCase,
    private readonly refreshGit: RefreshGitSourceUseCase,
    private readonly relocateSource: RelocateSourceUseCase,
    private readonly deleteGitBranch: DeleteGitBranchUseCase,
    private readonly listGitBranches: ListGitBranchesUseCase,
    private readonly detachSource: DetachSourceUseCase,
    private readonly setVisibility: SetSourceVisibilityUseCase,
    private readonly renameSource: RenameSourceUseCase,
    private readonly setDefaultSource: SetDefaultSourceUseCase,
    private readonly tickets: NodeTicketAccess,
  ) {}

  @UseGuards(SourceReadGuard)
  @Get()
  async list(
    @Param('orgId') orgId: string,
    @SurfaceHostIdHeader() surfaceHostId: string | null,
  ): Promise<SourcesListResponse> {
    return await this.listSources.execute({ orgId, surfaceHostId });
  }

  @UseGuards(SourceWriteGuard)
  @Post('git')
  @HttpCode(201)
  attachGitSource(
    @Param('orgId') orgId: string,
    @Body(AttachGitBodySchema) body: AttachGitBody,
  ): Promise<Source> {
    return this.attachGit.execute({
      orgId,
      url: body.url,
      name: body.name,
      hostId: body.hostId,
      uiVisibility: body.uiVisibility,
      branch: body.branch,
      credRef: body.credRef,
      accountId: body.accountId,
      repo: body.repo,
      destinationPath: body.destinationPath,
      operationId: body.operationId,
    });
  }

  @UseGuards(SourceWriteGuard)
  @Post('attach-ssh')
  @HttpCode(201)
  attachSshSource(
    @Param('orgId') orgId: string,
    @Body(AttachSshSourceBodySchema) body: AttachSshSourceBody,
    @SessionPrincipal() principal: Principal,
  ): Promise<Source> {
    return this.attachSsh.execute({
      principal,
      orgId,
      connectionId: body.connectionId,
      remotePath: body.remotePath,
      name: body.name,
      uiVisibility: body.uiVisibility,
    });
  }

  @Get('destination-default')
  async destinationDefaultPath(
    @Param('orgId') orgId: string,
    @Query(SourceDestinationDefaultQuerySchema) query: SourceDestinationDefaultQuery,
    @Ctx() ctx: BrixContext,
  ): Promise<SourceDestinationDefaultResponse> {
    await this.authorizeSessionOrTicket(ctx, orgId, 'source.read');
    return this.destinationDefault.execute({
      orgId,
      hostId: query.hostId,
      name: query.name,
    });
  }

  @UseGuards(SourceReadGuard)
  @Get(':sourceId')
  async get(
    @Param('orgId') orgId: string,
    @Param('sourceId') sourceId: string,
    @SurfaceHostIdHeader() surfaceHostId: string | null,
  ): Promise<Source> {
    return await this.getSource.execute({ orgId, sourceId, surfaceHostId });
  }

  @UseGuards(SourceReadGuard)
  @Get(':sourceId/host-status')
  async hostStatus(
    @Param('orgId') orgId: string,
    @Param('sourceId') sourceId: string,
    @SurfaceHostIdHeader() surfaceHostId: string | null,
  ): Promise<SourceHostStatusResponse> {
    return await this.getSourceHostStatus.execute({ orgId, sourceId, surfaceHostId });
  }

  @UseGuards(SourceReadGuard)
  @Get(':sourceId/location')
  async location(
    @Param('orgId') orgId: string,
    @Param('sourceId') sourceId: string,
    @Query(SourceLocationQuerySchema) query: SourceLocationQuery,
  ): Promise<SourceLocationResponse> {
    return await this.getSourceLocation.execute({ orgId, sourceId, hostId: query.hostId });
  }

  @Post(':sourceId/relocate')
  async relocate(
    @Param('orgId') orgId: string,
    @Param('sourceId') sourceId: string,
    @Body(RelocateSourceBodySchema) body: RelocateSourceBody,
    @Ctx() ctx: BrixContext,
  ): Promise<RelocateSourceResult> {
    await this.authorizeSessionOrTicket(ctx, orgId, 'source.write');
    return this.relocateSource.execute({
      orgId,
      sourceId,
      hostId: body.hostId,
      mode: body.mode,
      targetPath: body.destinationPath,
      confirmAdopt: body.confirmAdopt,
    });
  }

  @UseGuards(SourceWriteGuard)
  @Post(':sourceId/git/refresh')
  refreshGitSource(
    @Param('orgId') orgId: string,
    @Param('sourceId') sourceId: string,
    @Body(RefreshGitSourceBodySchema) body: RefreshGitSourceBody,
  ): Promise<Source> {
    return this.refreshGit.execute({
      orgId,
      sourceId,
      hostId: body.hostId,
      worktreeId: body.worktreeId,
    });
  }

  @UseGuards(SourceReadGuard)
  @Get(':sourceId/git/branches')
  gitBranches(
    @Param('orgId') orgId: string,
    @Param('sourceId') sourceId: string,
    @Query(GitHostQuerySchema) query: GitHostQuery,
  ): Promise<ListGitBranchesResult> {
    return this.listGitBranches.execute({ orgId, sourceId, hostId: query.hostId });
  }

  @UseGuards(SourceWriteGuard)
  @Post(':sourceId/git/branch/delete')
  deleteBranch(
    @Param('orgId') orgId: string,
    @Param('sourceId') sourceId: string,
    @Body(DeleteGitBranchBodySchema) body: DeleteGitBranchBody,
  ): Promise<Source> {
    return this.deleteGitBranch.execute({
      orgId,
      sourceId,
      hostId: body.hostId,
      branch: body.branch,
    });
  }

  @Delete(':sourceId')
  @HttpCode(204)
  async detach(
    @Param('orgId') orgId: string,
    @Param('sourceId') sourceId: string,
    @Body(DetachSourceBodySchema.optional()) body: DetachSourceBody | undefined,
    @Ctx() ctx: BrixContext,
  ): Promise<void> {
    await this.authorizeSessionOrTicket(ctx, orgId, 'source.write');
    await this.detachSource.execute({
      orgId,
      sourceId,
      deleteFiles: body?.deleteFiles,
      confirmedPaths: body?.confirmedPaths,
    });
  }

  @UseGuards(SourceWriteGuard)
  @Patch(':sourceId/visibility')
  async setSourceVisibility(
    @Param('orgId') orgId: string,
    @Param('sourceId') sourceId: string,
    @Body(SetSourceVisibilityBodySchema) body: SetSourceVisibilityBody,
    @SurfaceHostIdHeader() surfaceHostId: string | null,
  ): Promise<Source> {
    return await this.setVisibility.execute({
      orgId,
      sourceId,
      uiVisibility: body.uiVisibility,
      surfaceHostId,
    });
  }

  @UseGuards(SourceWriteGuard)
  @Patch(':sourceId/default')
  async setDefault(
    @Param('orgId') orgId: string,
    @Param('sourceId') sourceId: string,
    @SurfaceHostIdHeader() surfaceHostId: string | null,
  ): Promise<Source> {
    return await this.setDefaultSource.execute({
      orgId,
      sourceId,
      surfaceHostId,
    });
  }

  @UseGuards(SourceWriteGuard)
  @Patch(':sourceId')
  async rename(
    @Param('orgId') orgId: string,
    @Param('sourceId') sourceId: string,
    @Body(RenameSourceBodySchema) body: RenameSourceBody,
    @SurfaceHostIdHeader() surfaceHostId: string | null,
  ): Promise<Source> {
    return await this.renameSource.execute({
      orgId,
      sourceId,
      name: body.name,
      surfaceHostId,
    });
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
