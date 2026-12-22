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
  BoardFlow,
  BoardRuleInput,
  BoardStatusInput,
  BoardTransferDocument,
  CreateIssueBoardBody,
  CreateIssueBoardResponse,
  GetIssueBoardResponse,
  ImportIssueBoardBody,
  ImportIssueBoardResponse,
  ListIssueBoardsQuery,
  ListIssueBoardsResponse,
  PreviewBoardRulesBody,
  PreviewBoardRulesResponse,
  ReorderBoardRulesBody,
  ReorderBoardStatusesBody,
  UpdateIssueBoardBody,
} from '@harnesys/contracts';
import {
  BoardRuleInputSchema,
  BoardStatusInputSchema,
  CreateIssueBoardBodySchema,
  ImportIssueBoardBodySchema,
  ListIssueBoardsQuerySchema,
  PreviewBoardRulesBodySchema,
  ReorderBoardRulesBodySchema,
  ReorderBoardStatusesBodySchema,
  UpdateIssueBoardBodySchema,
} from '@harnesys/contracts';
import { projectBoardFlow } from 'harnesys';
import { AddBoardStatusUseCase } from '../../application/issues/add-board-status.use-case.ts';
import { CreateIssueBoardUseCase } from '../../application/issues/create-issue-board.use-case.ts';
import { DeleteIssueBoardUseCase } from '../../application/issues/delete-issue-board.use-case.ts';
import { ExportIssueBoardUseCase } from '../../application/issues/export-issue-board.use-case.ts';
import { GetIssueBoardUseCase } from '../../application/issues/get-issue-board.use-case.ts';
import { ImportIssueBoardUseCase } from '../../application/issues/import-issue-board.use-case.ts';
import { ListIssueBoardsUseCase } from '../../application/issues/list-issue-boards.use-case.ts';
import { PreviewBoardRulesUseCase } from '../../application/issues/preview-board-rules.use-case.ts';
import { RemoveBoardRuleUseCase } from '../../application/issues/remove-board-rule.use-case.ts';
import { RemoveBoardStatusUseCase } from '../../application/issues/remove-board-status.use-case.ts';
import { ReorderBoardRulesUseCase } from '../../application/issues/reorder-board-rules.use-case.ts';
import { ReorderBoardStatusesUseCase } from '../../application/issues/reorder-board-statuses.use-case.ts';
import { SaveBoardRuleUseCase } from '../../application/issues/save-board-rule.use-case.ts';
import { SetIssueBoardArchiveUseCase } from '../../application/issues/set-issue-board-archive.use-case.ts';
import { UpdateBoardStatusUseCase } from '../../application/issues/update-board-status.use-case.ts';
import { UpdateIssueBoardUseCase } from '../../application/issues/update-issue-board.use-case.ts';
import { principalUserId } from '../../application/threads/run-attribution.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { DeskReadGuard, DeskWriteGuard } from '../guards/desk-access.guard.ts';
import { OrgAccessGuard } from '../guards/org-access.guard.ts';
import { SessionPrincipal } from '../guards/session.guard.ts';

@UseGuards(OrgAccessGuard, DeskReadGuard)
@Controller('orgs/:orgId/boards')
export class BoardsController {
  constructor(
    private readonly listBoards: ListIssueBoardsUseCase,
    private readonly createBoard: CreateIssueBoardUseCase,
    private readonly getBoard: GetIssueBoardUseCase,
    private readonly exportBoard: ExportIssueBoardUseCase,
    private readonly importBoard: ImportIssueBoardUseCase,
    private readonly updateBoard: UpdateIssueBoardUseCase,
    private readonly addBoardStatus: AddBoardStatusUseCase,
    private readonly updateBoardStatus: UpdateBoardStatusUseCase,
    private readonly removeBoardStatus: RemoveBoardStatusUseCase,
    private readonly reorderBoardStatuses: ReorderBoardStatusesUseCase,
    private readonly saveBoardRule: SaveBoardRuleUseCase,
    private readonly removeBoardRule: RemoveBoardRuleUseCase,
    private readonly reorderBoardRules: ReorderBoardRulesUseCase,
    private readonly previewBoardRules: PreviewBoardRulesUseCase,
    private readonly setArchive: SetIssueBoardArchiveUseCase,
    private readonly deleteBoard: DeleteIssueBoardUseCase,
  ) {}

  @Get()
  list(
    @Param('orgId') orgId: string,
    @Query(ListIssueBoardsQuerySchema) query: ListIssueBoardsQuery,
  ): Promise<ListIssueBoardsResponse> {
    return this.listBoards.execute(orgId, {
      includeArchived: query.includeArchived === 'true',
    });
  }

  @UseGuards(DeskWriteGuard)
  @Post()
  @HttpCode(201)
  create(
    @Param('orgId') orgId: string,
    @Body(CreateIssueBoardBodySchema) body: CreateIssueBoardBody,
  ): Promise<CreateIssueBoardResponse> {
    return this.createBoard.execute({ orgId, body });
  }

  @UseGuards(DeskWriteGuard)
  @Post('import')
  @HttpCode(201)
  import(
    @Param('orgId') orgId: string,
    @SessionPrincipal() principal: Principal,
    @Body(ImportIssueBoardBodySchema) body: ImportIssueBoardBody,
  ): Promise<ImportIssueBoardResponse> {
    return this.importBoard.execute({
      orgId,
      principal,
      actorUserId: principalUserId(principal),
      body,
    });
  }

  @Get(':boardId')
  get(
    @Param('orgId') orgId: string,
    @Param('boardId') boardId: string,
  ): Promise<GetIssueBoardResponse> {
    return this.getBoard.execute({ orgId, boardId });
  }

  @Get(':boardId/export')
  exportDocument(
    @Param('orgId') orgId: string,
    @Param('boardId') boardId: string,
  ): Promise<BoardTransferDocument> {
    return this.exportBoard.execute({ orgId, boardId });
  }

  @Get(':boardId/flow')
  async flow(@Param('orgId') orgId: string, @Param('boardId') boardId: string): Promise<BoardFlow> {
    const { board } = await this.getBoard.execute({ orgId, boardId });
    return projectBoardFlow(board);
  }

  @UseGuards(DeskWriteGuard)
  @Patch(':boardId')
  update(
    @Param('orgId') orgId: string,
    @Param('boardId') boardId: string,
    @Body(UpdateIssueBoardBodySchema) body: UpdateIssueBoardBody,
  ): Promise<GetIssueBoardResponse> {
    return this.updateBoard.execute({ orgId, boardId, body });
  }

  @UseGuards(DeskWriteGuard)
  @Post(':boardId/statuses')
  @HttpCode(201)
  addStatus(
    @Param('orgId') orgId: string,
    @Param('boardId') boardId: string,
    @Body(BoardStatusInputSchema) input: BoardStatusInput,
  ): Promise<GetIssueBoardResponse> {
    return this.addBoardStatus.execute({ orgId, boardId, input });
  }

  @UseGuards(DeskWriteGuard)
  @Put(':boardId/statuses/order')
  reorderStatuses(
    @Param('orgId') orgId: string,
    @Param('boardId') boardId: string,
    @Body(ReorderBoardStatusesBodySchema) body: ReorderBoardStatusesBody,
  ): Promise<GetIssueBoardResponse> {
    return this.reorderBoardStatuses.execute({ orgId, boardId, order: body.order });
  }

  @UseGuards(DeskWriteGuard)
  @Patch(':boardId/statuses/:statusKey')
  updateStatus(
    @Param('orgId') orgId: string,
    @Param('boardId') boardId: string,
    @Param('statusKey') statusKey: string,
    @Body(BoardStatusInputSchema) input: BoardStatusInput,
  ): Promise<GetIssueBoardResponse> {
    return this.updateBoardStatus.execute({ orgId, boardId, statusKey, input });
  }

  @UseGuards(DeskWriteGuard)
  @Delete(':boardId/statuses/:statusKey')
  removeStatus(
    @Param('orgId') orgId: string,
    @Param('boardId') boardId: string,
    @Param('statusKey') statusKey: string,
  ): Promise<GetIssueBoardResponse> {
    return this.removeBoardStatus.execute({ orgId, boardId, statusKey });
  }

  @UseGuards(DeskWriteGuard)
  @Post(':boardId/rules')
  @HttpCode(201)
  saveRule(
    @Param('orgId') orgId: string,
    @Param('boardId') boardId: string,
    @SessionPrincipal() principal: Principal,
    @Body(BoardRuleInputSchema) input: BoardRuleInput,
  ): Promise<GetIssueBoardResponse> {
    return this.saveBoardRule.execute({
      orgId,
      boardId,
      principal,
      actorUserId: principalUserId(principal),
      input,
    });
  }

  @UseGuards(DeskWriteGuard)
  @Put(':boardId/rules/order')
  reorderRules(
    @Param('orgId') orgId: string,
    @Param('boardId') boardId: string,
    @Body(ReorderBoardRulesBodySchema) body: ReorderBoardRulesBody,
  ): Promise<GetIssueBoardResponse> {
    return this.reorderBoardRules.execute({ orgId, boardId, order: body.order });
  }

  @Post(':boardId/rules/preview')
  previewRules(
    @Param('orgId') orgId: string,
    @Param('boardId') boardId: string,
    @Body(PreviewBoardRulesBodySchema) body: PreviewBoardRulesBody,
  ): Promise<PreviewBoardRulesResponse> {
    return this.previewBoardRules.execute({
      orgId,
      boardId,
      issueId: body.issueId,
      ...(body.statusKey !== undefined ? { statusKey: body.statusKey } : {}),
      ...(body.assigneeActorId !== undefined ? { assigneeActorId: body.assigneeActorId } : {}),
      ...(body.assigneeAgentId !== undefined ? { assigneeAgentId: body.assigneeAgentId } : {}),
      ...(body.outcome !== undefined ? { outcome: body.outcome } : {}),
      ...(body.verdict !== undefined ? { verdict: body.verdict } : {}),
      ...(body.workflowOutcome !== undefined ? { workflowOutcome: body.workflowOutcome } : {}),
      ...(body.workflowVerdict !== undefined ? { workflowVerdict: body.workflowVerdict } : {}),
      ...(body.workflowStep !== undefined ? { workflowStep: body.workflowStep } : {}),
    });
  }

  @UseGuards(DeskWriteGuard)
  @Patch(':boardId/rules/:ruleId')
  updateRule(
    @Param('orgId') orgId: string,
    @Param('boardId') boardId: string,
    @Param('ruleId') ruleId: string,
    @SessionPrincipal() principal: Principal,
    @Body(BoardRuleInputSchema) input: BoardRuleInput,
  ): Promise<GetIssueBoardResponse> {
    return this.saveBoardRule.execute({
      orgId,
      boardId,
      ruleId,
      principal,
      actorUserId: principalUserId(principal),
      input,
    });
  }

  @UseGuards(DeskWriteGuard)
  @Delete(':boardId/rules/:ruleId')
  removeRule(
    @Param('orgId') orgId: string,
    @Param('boardId') boardId: string,
    @Param('ruleId') ruleId: string,
  ): Promise<GetIssueBoardResponse> {
    return this.removeBoardRule.execute({ orgId, boardId, ruleId });
  }

  @UseGuards(DeskWriteGuard)
  @Patch(':boardId/archive')
  archive(
    @Param('orgId') orgId: string,
    @Param('boardId') boardId: string,
  ): Promise<GetIssueBoardResponse> {
    return this.setArchive.execute({ orgId, boardId, archived: true });
  }

  @UseGuards(DeskWriteGuard)
  @Patch(':boardId/unarchive')
  unarchive(
    @Param('orgId') orgId: string,
    @Param('boardId') boardId: string,
  ): Promise<GetIssueBoardResponse> {
    return this.setArchive.execute({ orgId, boardId, archived: false });
  }

  @UseGuards(DeskWriteGuard)
  @Delete(':boardId')
  @HttpCode(204)
  async delete(@Param('orgId') orgId: string, @Param('boardId') boardId: string): Promise<void> {
    await this.deleteBoard.execute({ orgId, boardId });
  }
}
