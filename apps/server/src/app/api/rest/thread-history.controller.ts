import { Controller, Get, HttpCode, Param, Post, Query, UseGuards } from '@harnesys/brix';
import type {
  CancelRunResponse,
  ThreadArtifactsResponse,
  ThreadHistoryPage,
  ThreadHistoryQuery,
  ThreadSearchQuery,
  ThreadSearchResponse,
  ThreadSubtreeResponse,
  ThreadSummary,
} from '@harnesys/contracts';
import { ThreadHistoryQuerySchema, ThreadSearchQuerySchema } from '@harnesys/contracts';
import { GetRunSubtreeUseCase } from '../../application/threads/get-run-subtree.use-case.ts';
import { GetThreadHistoryUseCase } from '../../application/threads/get-thread-history.use-case.ts';
import { GetThreadSummaryUseCase } from '../../application/threads/get-thread-summary.use-case.ts';
import {
  GetThreadWorkspacePathUseCase,
  type ThreadWorkspacePath,
} from '../../application/threads/get-thread-workspace-path.use-case.ts';
import { ListRunArtifactsUseCase } from '../../application/threads/list-run-artifacts.use-case.ts';
import { SearchThreadMessagesUseCase } from '../../application/threads/search-thread-messages.use-case.ts';
import { StopDelegatedThreadUseCase } from '../../application/threads/stop-delegated-thread.use-case.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { DeskReadGuard } from '../guards/desk-access.guard.ts';
import { OrgAccessGuard } from '../guards/org-access.guard.ts';
import { SessionPrincipal } from '../guards/session.guard.ts';
import {
  type ThreadWorkspacePathQuery,
  ThreadWorkspacePathQuerySchema,
} from './thread-workspace-path-query.schema.ts';

@UseGuards(OrgAccessGuard, DeskReadGuard)
@Controller('orgs/:orgId/threads')
export class ThreadHistoryController {
  constructor(
    private readonly getThreadHistory: GetThreadHistoryUseCase,
    private readonly searchThreadMessages: SearchThreadMessagesUseCase,
    private readonly getThreadSummary: GetThreadSummaryUseCase,
    private readonly getRunSubtree: GetRunSubtreeUseCase,
    private readonly listRunArtifacts: ListRunArtifactsUseCase,
    private readonly getThreadWorkspacePath: GetThreadWorkspacePathUseCase,
    private readonly stopDelegatedThread: StopDelegatedThreadUseCase,
  ) {}

  @Get(':threadId/history')
  history(
    @Param('orgId') orgId: string,
    @Param('threadId') threadId: string,
    @Query(ThreadHistoryQuerySchema) query: ThreadHistoryQuery,
    @SessionPrincipal() principal: Principal,
  ): Promise<ThreadHistoryPage> {
    return this.getThreadHistory.execute({
      orgId,
      threadId,
      ...(query.beforeThreadSeq === undefined ? {} : { beforeThreadSeq: query.beforeThreadSeq }),
      ...(query.fromThreadSeq === undefined ? {} : { fromThreadSeq: query.fromThreadSeq }),
      ...(query.toThreadSeq === undefined ? {} : { toThreadSeq: query.toThreadSeq }),
      ...(query.aroundThreadSeq === undefined ? {} : { aroundThreadSeq: query.aroundThreadSeq }),
      ...(query.aroundRunId === undefined ? {} : { aroundRunId: query.aroundRunId }),
      ...(query.limitRuns === undefined ? {} : { limitRuns: query.limitRuns }),
      ...(principal.kind === 'user' ? { userId: principal.userId } : {}),
      principal,
    });
  }

  @Get(':threadId/search')
  search(
    @Param('orgId') orgId: string,
    @Param('threadId') threadId: string,
    @Query(ThreadSearchQuerySchema) query: ThreadSearchQuery,
    @SessionPrincipal() principal: Principal,
  ): Promise<ThreadSearchResponse> {
    return this.searchThreadMessages.execute({
      orgId,
      threadId,
      query: query.q,
      ...(query.limit === undefined ? {} : { limit: query.limit }),
      principal,
    });
  }

  @Get(':threadId/workspace-path')
  workspacePath(
    @Param('orgId') orgId: string,
    @Param('threadId') threadId: string,
    @Query(ThreadWorkspacePathQuerySchema) query: ThreadWorkspacePathQuery,
  ): Promise<ThreadWorkspacePath> {
    return this.getThreadWorkspacePath.execute({ orgId, threadId, hostId: query.hostId });
  }

  @Get(':threadId/summary')
  summary(
    @Param('orgId') orgId: string,
    @Param('threadId') threadId: string,
    @SessionPrincipal() principal: Principal,
  ): Promise<ThreadSummary> {
    return this.getThreadSummary.execute({
      orgId,
      threadId,
      ...(principal.kind === 'user' ? { userId: principal.userId } : {}),
      principal,
    });
  }

  @Get(':threadId/runs/:runId/subtree')
  subtree(
    @Param('orgId') orgId: string,
    @Param('threadId') threadId: string,
    @Param('runId') runId: string,
    @SessionPrincipal() principal: Principal,
  ): Promise<ThreadSubtreeResponse> {
    return this.getRunSubtree.execute({ orgId, threadId, runId, principal });
  }

  @Post(':threadId/delegates/:delegateThreadId/stop')
  @HttpCode(200)
  stopDelegate(
    @Param('orgId') orgId: string,
    @Param('threadId') threadId: string,
    @Param('delegateThreadId') delegateThreadId: string,
    @SessionPrincipal() principal: Principal,
  ): Promise<CancelRunResponse> {
    return this.stopDelegatedThread.execute({
      orgId,
      threadId,
      delegateThreadId,
      principal,
    });
  }

  @Get(':threadId/artifacts')
  artifacts(
    @Param('orgId') orgId: string,
    @Param('threadId') threadId: string,
    @SessionPrincipal() principal: Principal,
  ): Promise<ThreadArtifactsResponse> {
    return this.listRunArtifacts.execute({ orgId, threadId, principal });
  }
}
