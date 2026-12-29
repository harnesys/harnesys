import { Body, Controller, Delete, Get, Param, Put, Query, UseGuards } from '@harnesys/brix';
import { DeleteGitHookUseCase } from '../../application/source/delete-git-hook.use-case.ts';
import { GetGitHookUseCase } from '../../application/source/get-git-hook.use-case.ts';
import { GetGitHooksUseCase } from '../../application/source/get-git-hooks.use-case.ts';
import { PutGitHookUseCase } from '../../application/source/put-git-hook.use-case.ts';
import { SetGitHooksConfigUseCase } from '../../application/source/set-git-hooks-config.use-case.ts';
import type { GitHookContent, GitHooksState } from '../../domain/source/git-vcs.types.ts';
import { OrgAccessGuard } from '../guards/org-access.guard.ts';
import { SourceReadGuard, SourceWriteGuard } from '../guards/org-capability.guard.ts';
import * as gitSchema from './source-git.schema.ts';

@UseGuards(OrgAccessGuard, SourceReadGuard)
@Controller('orgs/:orgId/sources/:sourceId/git')
export class SourceGitHooksController {
  constructor(
    private readonly getGitHooks: GetGitHooksUseCase,
    private readonly getGitHook: GetGitHookUseCase,
    private readonly putGitHook: PutGitHookUseCase,
    private readonly deleteGitHook: DeleteGitHookUseCase,
    private readonly setGitHooksConfig: SetGitHooksConfigUseCase,
  ) {}

  @Get('hooks')
  hooks(
    @Param('orgId') orgId: string,
    @Param('sourceId') sourceId: string,
    @Query(gitSchema.GitHostWorktreeQuerySchema) query: gitSchema.GitHostWorktreeQuery,
  ): Promise<GitHooksState> {
    return this.getGitHooks.execute({
      orgId,
      sourceId,
      hostId: query.hostId,
      worktreeId: query.worktreeId,
    });
  }

  @Get('hooks/:name')
  hook(
    @Param('orgId') orgId: string,
    @Param('sourceId') sourceId: string,
    @Param('name') name: string,
    @Query(gitSchema.GitHostWorktreeQuerySchema) query: gitSchema.GitHostWorktreeQuery,
  ): Promise<GitHookContent> {
    return this.getGitHook.execute({
      orgId,
      sourceId,
      hostId: query.hostId,
      worktreeId: query.worktreeId,
      name,
    });
  }

  @UseGuards(SourceWriteGuard)
  @Put('hooks/:name')
  putHook(
    @Param('orgId') orgId: string,
    @Param('sourceId') sourceId: string,
    @Param('name') name: string,
    @Body(gitSchema.PutGitHookBodySchema) body: gitSchema.PutGitHookBody,
  ): Promise<{ ok: true }> {
    return this.putGitHook.execute({
      orgId,
      sourceId,
      hostId: body.hostId,
      worktreeId: body.worktreeId,
      name,
      ...(body.content !== undefined ? { content: body.content } : {}),
      ...(body.enabled !== undefined ? { enabled: body.enabled } : {}),
    });
  }

  @UseGuards(SourceWriteGuard)
  @Delete('hooks/:name')
  deleteHook(
    @Param('orgId') orgId: string,
    @Param('sourceId') sourceId: string,
    @Param('name') name: string,
    @Query(gitSchema.GitHostWorktreeQuerySchema) query: gitSchema.GitHostWorktreeQuery,
  ): Promise<{ ok: true }> {
    return this.deleteGitHook.execute({
      orgId,
      sourceId,
      hostId: query.hostId,
      worktreeId: query.worktreeId,
      name,
    });
  }

  @UseGuards(SourceWriteGuard)
  @Put('hooks-config')
  hooksConfig(
    @Param('orgId') orgId: string,
    @Param('sourceId') sourceId: string,
    @Body(gitSchema.SetGitHooksConfigBodySchema) body: gitSchema.SetGitHooksConfigBody,
  ): Promise<{ ok: true }> {
    return this.setGitHooksConfig.execute({
      orgId,
      sourceId,
      hostId: body.hostId,
      worktreeId: body.worktreeId,
      mode: body.mode,
      ...(body.path !== undefined ? { path: body.path } : {}),
    });
  }
}
