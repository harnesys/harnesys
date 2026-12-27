import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Put,
  Query,
  UseGuards,
} from '@harnesys/brix';
import type {
  ListMemoryRetrievalsQuery,
  ListMemoryTracesQuery,
  ListSemanticQuery,
  MemoryOverviewAgentRow,
  MemoryPassProgress,
  MemoryRecord,
  MemoryRetrievalRow,
  MemoryTraceRow,
  PinRecord,
  UpdateSemanticBody,
  UpsertPinBody,
  UpsertSemanticBody,
} from '@harnesys/contracts';
import {
  ListMemoryRetrievalsQuerySchema,
  ListMemoryTracesQuerySchema,
  ListSemanticQuerySchema,
  MEMORY_PASS_PROGRESS_EVENT,
  MEMORY_PASS_RESULT_EVENT,
  type MemorySettingsBody,
  MemorySettingsBodySchema,
  type MemoryStatusQuery,
  MemoryStatusQuerySchema,
  UpdateSemanticBodySchema,
  UpsertPinBodySchema,
  UpsertSemanticBodySchema,
} from '@harnesys/contracts';
import {
  ApprovePromotionUseCase,
  type PromotionDecisionResult,
} from '../../application/memory/approve-promotion.use-case.ts';
import { DeletePinUseCase } from '../../application/memory/delete-pin.use-case.ts';
import { DeleteSemanticUseCase } from '../../application/memory/delete-semantic.use-case.ts';
import { GetMemoryOverviewUseCase } from '../../application/memory/get-memory-overview.use-case.ts';
import {
  GetMemoryStatusUseCase,
  type MemoryEmbeddingsStatus,
} from '../../application/memory/get-memory-status.use-case.ts';
import { ListMemoryRetrievalsUseCase } from '../../application/memory/list-memory-retrievals.use-case.ts';
import { ListMemoryTracesUseCase } from '../../application/memory/list-memory-traces.use-case.ts';
import { ListPinsUseCase } from '../../application/memory/list-pins.use-case.ts';
import { ListPromotionsUseCase } from '../../application/memory/list-promotions.use-case.ts';
import { ListSemanticUseCase } from '../../application/memory/list-semantic.use-case.ts';
import { ReindexMemoryUseCase } from '../../application/memory/reindex-memory.use-case.ts';
import { ReindexSemanticUseCase } from '../../application/memory/reindex-semantic.use-case.ts';
import { RejectPromotionUseCase } from '../../application/memory/reject-promotion.use-case.ts';
import { RunMemoryPassUseCase } from '../../application/memory/run-memory-pass.use-case.ts';
import { UpdateSemanticUseCase } from '../../application/memory/update-semantic.use-case.ts';
import { UpsertMemorySettingsUseCase } from '../../application/memory/upsert-memory-settings.use-case.ts';
import { UpsertPinUseCase } from '../../application/memory/upsert-pin.use-case.ts';
import { UpsertSemanticUseCase } from '../../application/memory/upsert-semantic.use-case.ts';
import type { PromotionFactRow } from '../../domain/agent/agent-memory.port.ts';
import { DeskReadGuard, DeskWriteGuard } from '../guards/desk-access.guard.ts';
import { OrgAccessGuard } from '../guards/org-access.guard.ts';
import { streamJobSse } from './sse-job.ts';

@UseGuards(OrgAccessGuard, DeskReadGuard)
@Controller('orgs/:orgId/agents/:agentId')
export class MemoryController {
  constructor(
    private readonly listPins: ListPinsUseCase,
    private readonly upsertPin: UpsertPinUseCase,
    private readonly deletePin: DeletePinUseCase,
    private readonly listSemantic: ListSemanticUseCase,
    private readonly upsertSemantic: UpsertSemanticUseCase,
    private readonly updateSemantic: UpdateSemanticUseCase,
    private readonly deleteSemantic: DeleteSemanticUseCase,
    private readonly listPromotions: ListPromotionsUseCase,
    private readonly approvePromotion: ApprovePromotionUseCase,
    private readonly rejectPromotion: RejectPromotionUseCase,
    private readonly listTraces: ListMemoryTracesUseCase,
    private readonly listRetrievals: ListMemoryRetrievalsUseCase,
    private readonly reindexSemantic: ReindexSemanticUseCase,
    private readonly reindex: ReindexMemoryUseCase,
  ) {}

  @Get('pins')
  pins(@Param('orgId') orgId: string, @Param('agentId') agentId: string): Promise<PinRecord[]> {
    return this.listPins.execute({ orgId, agentId });
  }

  @UseGuards(DeskWriteGuard)
  @Put('pins/:key')
  putPin(
    @Param('orgId') orgId: string,
    @Param('agentId') agentId: string,
    @Param('key') key: string,
    @Body(UpsertPinBodySchema) body: UpsertPinBody,
  ): Promise<PinRecord> {
    return this.upsertPin.execute({
      orgId,
      agentId,
      key: decodeURIComponent(key),
      text: body.text,
    });
  }

  @UseGuards(DeskWriteGuard)
  @Delete('pins/:key')
  @HttpCode(204)
  removePin(
    @Param('orgId') orgId: string,
    @Param('agentId') agentId: string,
    @Param('key') key: string,
  ): Promise<void> {
    return this.deletePin.execute({ orgId, agentId, key: decodeURIComponent(key) });
  }

  @Get('semantic')
  semantic(
    @Param('orgId') orgId: string,
    @Param('agentId') agentId: string,
    @Query(ListSemanticQuerySchema) query: ListSemanticQuery,
  ): Promise<MemoryRecord[]> {
    return this.listSemantic.execute({
      orgId,
      agentId,
      scope: query.scope,
      limit: query.limit,
      threadId: query.threadId,
    });
  }

  @UseGuards(DeskWriteGuard)
  @Post('semantic')
  @HttpCode(201)
  postSemantic(
    @Param('orgId') orgId: string,
    @Param('agentId') agentId: string,
    @Body(UpsertSemanticBodySchema) body: UpsertSemanticBody,
  ): Promise<MemoryRecord> {
    return this.upsertSemantic.execute({ orgId, agentId, ...body });
  }

  @UseGuards(DeskWriteGuard)
  @Patch('semantic/:id')
  patchSemantic(
    @Param('orgId') orgId: string,
    @Param('agentId') agentId: string,
    @Param('id') id: string,
    @Body(UpdateSemanticBodySchema) body: UpdateSemanticBody,
  ): Promise<MemoryRecord> {
    return this.updateSemantic.execute({ orgId, agentId, id, text: body.text });
  }

  @UseGuards(DeskWriteGuard)
  @Delete('semantic/:id')
  @HttpCode(204)
  removeSemantic(
    @Param('orgId') orgId: string,
    @Param('agentId') agentId: string,
    @Param('id') id: string,
  ): Promise<void> {
    return this.deleteSemantic.execute({ orgId, agentId, id });
  }

  @UseGuards(DeskWriteGuard)
  @Post('semantic/:id/reindex')
  @HttpCode(200)
  reindexSemanticFact(
    @Param('orgId') orgId: string,
    @Param('agentId') agentId: string,
    @Param('id') id: string,
  ): Promise<MemoryRecord> {
    return this.reindexSemantic.execute({ orgId, agentId, id });
  }

  @UseGuards(DeskWriteGuard)
  @Post('memory/reindex')
  reindexAgentMemory(@Param('orgId') orgId: string, @Param('agentId') agentId: string): Response {
    return streamJobSse('reindex.result', 'Memory reindex failed', (emit) =>
      this.reindex.execute({
        orgId,
        agentId,
        onProgress: (progress) => emit('reindex.progress', JSON.stringify(progress)),
      }),
    );
  }

  @Get('memory/promotions')
  promotions(
    @Param('orgId') orgId: string,
    @Param('agentId') agentId: string,
  ): Promise<PromotionFactRow[]> {
    return this.listPromotions.execute({ orgId, agentId });
  }

  @Get('memory/traces')
  traces(
    @Param('orgId') orgId: string,
    @Param('agentId') agentId: string,
    @Query(ListMemoryTracesQuerySchema) query: ListMemoryTracesQuery,
  ): Promise<MemoryTraceRow[]> {
    return this.listTraces.execute({ orgId, agentId, limit: query.limit });
  }

  @Get('memory/retrievals')
  retrievals(
    @Param('orgId') orgId: string,
    @Param('agentId') agentId: string,
    @Query(ListMemoryRetrievalsQuerySchema) query: ListMemoryRetrievalsQuery,
  ): Promise<MemoryRetrievalRow[]> {
    return this.listRetrievals.execute({
      orgId,
      agentId,
      limit: query.limit,
      since: query.since,
    });
  }

  @UseGuards(DeskWriteGuard)
  @Post('memory/promotions/:promotionId/approve')
  @HttpCode(200)
  approve(
    @Param('orgId') orgId: string,
    @Param('agentId') agentId: string,
    @Param('promotionId') promotionId: string,
  ): Promise<PromotionDecisionResult> {
    return this.approvePromotion.execute({ orgId, agentId, promotionId });
  }

  @UseGuards(DeskWriteGuard)
  @Post('memory/promotions/:promotionId/reject')
  @HttpCode(200)
  reject(
    @Param('orgId') orgId: string,
    @Param('agentId') agentId: string,
    @Param('promotionId') promotionId: string,
  ): Promise<PromotionDecisionResult> {
    return this.rejectPromotion.execute({ orgId, agentId, promotionId });
  }
}

@UseGuards(OrgAccessGuard, DeskReadGuard)
@Controller('orgs/:orgId/memory')
export class MemoryStatusController {
  constructor(
    private readonly memoryStatus: GetMemoryStatusUseCase,
    private readonly memoryOverview: GetMemoryOverviewUseCase,
    private readonly upsertSettings: UpsertMemorySettingsUseCase,
    private readonly runPass: RunMemoryPassUseCase,
  ) {}

  @Get('status')
  status(
    @Param('orgId') orgId: string,
    @Query(MemoryStatusQuerySchema) query: MemoryStatusQuery,
  ): Promise<MemoryEmbeddingsStatus> {
    return this.memoryStatus.execute(orgId, query.agentId);
  }

  @Get('overview')
  overview(@Param('orgId') orgId: string): Promise<MemoryOverviewAgentRow[]> {
    return this.memoryOverview.execute(orgId);
  }

  @UseGuards(DeskWriteGuard)
  @Post('run')
  run(@Param('orgId') orgId: string): Response {
    return streamJobSse(MEMORY_PASS_RESULT_EVENT, 'Memory pass failed', (emit) =>
      this.runPass.execute(
        orgId,
        (agent) =>
          emit(
            MEMORY_PASS_PROGRESS_EVENT,
            JSON.stringify({ phase: 'agent', agent } satisfies MemoryPassProgress),
          ),
        (total) =>
          emit(
            MEMORY_PASS_PROGRESS_EVENT,
            JSON.stringify({ phase: 'start', total } satisfies MemoryPassProgress),
          ),
      ),
    );
  }

  @UseGuards(DeskWriteGuard)
  @Put('settings')
  @HttpCode(200)
  settings(
    @Param('orgId') orgId: string,
    @Body(MemorySettingsBodySchema) body: MemorySettingsBody,
  ): Promise<MemoryEmbeddingsStatus> {
    return this.upsertSettings.execute({
      orgId,
      ...(body.embedModelId === undefined ? {} : { embedModelId: body.embedModelId }),
      ...(body.decisionModelId === undefined ? {} : { decisionModelId: body.decisionModelId }),
      ...(body.triageRubric === undefined ? {} : { triageRubric: body.triageRubric }),
    });
  }
}
