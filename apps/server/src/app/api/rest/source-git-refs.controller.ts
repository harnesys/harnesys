import { Body, Controller, Get, Param, Post, Query, UseGuards } from '@harnesys/brix';
import { CompareGitRefsUseCase } from '../../application/source/compare-git-refs.use-case.ts';
import { DeleteGitTagUseCase } from '../../application/source/delete-git-tag.use-case.ts';
import { DeleteRemoteBranchUseCase } from '../../application/source/delete-remote-branch.use-case.ts';
import { RebaseGitBranchUseCase } from '../../application/source/rebase-git-branch.use-case.ts';
import { RenameGitBranchUseCase } from '../../application/source/rename-git-branch.use-case.ts';
import { UpdateGitBranchUseCase } from '../../application/source/update-git-branch.use-case.ts';
import type { GitCompareResponse } from '../../domain/source/git-vcs.types.ts';
import { OrgAccessGuard } from '../guards/org-access.guard.ts';
import { SourceReadGuard, SourceWriteGuard } from '../guards/org-capability.guard.ts';
import * as gitSchema from './source-git.schema.ts';

@UseGuards(OrgAccessGuard, SourceReadGuard)
@Controller('orgs/:orgId/sources/:sourceId/git')
export class SourceGitRefsController {
  constructor(
    private readonly compareGitRefs: CompareGitRefsUseCase,
    private readonly rebaseGitBranch: RebaseGitBranchUseCase,
    private readonly renameGitBranch: RenameGitBranchUseCase,
    private readonly updateGitBranch: UpdateGitBranchUseCase,
    private readonly deleteGitTag: DeleteGitTagUseCase,
    private readonly deleteRemoteBranchUseCase: DeleteRemoteBranchUseCase,
  ) {}

  @Get('compare')
  compare(
    @Param('orgId') orgId: string,
    @Param('sourceId') sourceId: string,
    @Query(gitSchema.GitCompareQuerySchema) query: gitSchema.GitCompareQuery,
  ): Promise<GitCompareResponse> {
    return this.compareGitRefs.execute({
      orgId,
      sourceId,
      hostId: query.hostId,
      worktreeId: query.worktreeId,
      ref: query.ref,
      ...(query.against ? { against: query.against } : {}),
    });
  }

  @UseGuards(SourceWriteGuard)
  @Post('rebase')
  rebase(
    @Param('orgId') orgId: string,
    @Param('sourceId') sourceId: string,
    @Body(gitSchema.RebaseGitBodySchema) body: gitSchema.RebaseGitBody,
  ): Promise<{ ok: true }> {
    return this.rebaseGitBranch.execute({
      orgId,
      sourceId,
      hostId: body.hostId,
      worktreeId: body.worktreeId,
      onto: body.onto,
    });
  }

  @UseGuards(SourceWriteGuard)
  @Post('branch/rename')
  renameBranch(
    @Param('orgId') orgId: string,
    @Param('sourceId') sourceId: string,
    @Body(gitSchema.RenameGitBranchBodySchema) body: gitSchema.RenameGitBranchBody,
  ): Promise<{ ok: true }> {
    return this.renameGitBranch.execute({
      orgId,
      sourceId,
      hostId: body.hostId,
      worktreeId: body.worktreeId,
      oldName: body.oldName,
      newName: body.newName,
    });
  }

  @UseGuards(SourceWriteGuard)
  @Post('branch/update')
  updateBranch(
    @Param('orgId') orgId: string,
    @Param('sourceId') sourceId: string,
    @Body(gitSchema.UpdateGitBranchBodySchema) body: gitSchema.UpdateGitBranchBody,
  ): Promise<{ ok: true }> {
    return this.updateGitBranch.execute({
      orgId,
      sourceId,
      hostId: body.hostId,
      worktreeId: body.worktreeId,
      branch: body.branch,
    });
  }

  @UseGuards(SourceWriteGuard)
  @Post('tag/delete')
  deleteTag(
    @Param('orgId') orgId: string,
    @Param('sourceId') sourceId: string,
    @Body(gitSchema.DeleteGitTagBodySchema) body: gitSchema.DeleteGitTagBody,
  ): Promise<{ ok: true }> {
    return this.deleteGitTag.execute({
      orgId,
      sourceId,
      hostId: body.hostId,
      worktreeId: body.worktreeId,
      tag: body.tag,
    });
  }

  @UseGuards(SourceWriteGuard)
  @Post('remote-branch/delete')
  deleteRemoteBranch(
    @Param('orgId') orgId: string,
    @Param('sourceId') sourceId: string,
    @Body(gitSchema.DeleteRemoteBranchBodySchema) body: gitSchema.DeleteRemoteBranchBody,
  ): Promise<{ ok: true }> {
    return this.deleteRemoteBranchUseCase.execute({
      orgId,
      sourceId,
      hostId: body.hostId,
      worktreeId: body.worktreeId,
      remote: body.remote,
      branch: body.branch,
    });
  }
}
