import { ForbiddenException, Injectable } from '@harnesys/brix';
import type {
  BoardImportLabelMapping,
  BoardRuleInput,
  BoardStatus,
  BoardTransferLabelRef,
  ImportIssueBoardBody,
  ImportIssueBoardResponse,
} from '@harnesys/contracts';
import { ActorDirectoryPort } from '../../domain/actor/actor-directory.port.ts';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import { DepartmentRegistryPort } from '../../domain/department/department-registry.port.ts';
import { ExecutionProfilePort } from '../../domain/execution-profile/execution-profile.port.ts';
import { authorize } from '../../domain/identity/authorize.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import {
  BoardImportValidationException,
  BoardValidationException,
} from '../../domain/issue/board.error.ts';
import type { IssueBoardRecord } from '../../domain/issue/board.ts';
import { IssueBoardRepositoryPort } from '../../domain/issue/board-repository.port.ts';
import { validateStatuses } from '../../domain/issue/board-validation.ts';
import { IssueEventsPort } from '../../domain/issue/issue-events.port.ts';
import type { IssueLabelInsert, IssueLabelRecord } from '../../domain/issue/label.ts';
import { IssueLabelRepositoryPort } from '../../domain/issue/label-repository.port.ts';
import { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import { parseBoardRuleInput, validateBoardRuleReferences } from './board-rule-validation.ts';
import { collectBoardRuleReferenceIds, remapBoardRules } from './board-transfer-mapper.ts';
import { toBoardPublic } from './issue-mappers.ts';
import { resolveLabelColor } from './label-color.ts';

export interface ImportIssueBoardRequest {
  orgId: string;
  principal?: Principal;
  actorUserId?: string | null;
  actorAgentId?: string | null;
  body: ImportIssueBoardBody;
}

interface ResolvedLabels {
  ids: Map<string, string>;
  toCreate: IssueLabelInsert[];
}

interface LabelResolutionContext {
  orgId: string;
  existing: IssueLabelRecord[];
  refs: Map<string, BoardTransferLabelRef>;
  ids: Map<string, string>;
  toCreate: IssueLabelInsert[];
  now: string;
}

@Injectable()
export class ImportIssueBoardUseCase {
  constructor(
    private readonly boards: IssueBoardRepositoryPort,
    private readonly labels: IssueLabelRepositoryPort,
    private readonly agents: AgentRegistryPort,
    private readonly actors: ActorDirectoryPort,
    private readonly departments: DepartmentRegistryPort,
    private readonly profiles: ExecutionProfilePort,
    private readonly events: IssueEventsPort,
    private readonly transactions: OrgTransactionPort,
  ) {}

  async execute(request: ImportIssueBoardRequest): Promise<ImportIssueBoardResponse> {
    if (
      request.principal !== undefined &&
      !authorize(request.principal, 'desk.write', { orgId: request.orgId })
    ) {
      throw new ForbiddenException('desk.write capability is required');
    }
    const { orgId } = request;
    const definition = request.body.board;
    const statusIssues = validateStatuses(definition.statuses);
    if (statusIssues.length > 0) {
      throw new BoardValidationException(statusIssues);
    }
    return this.transactions.runInTransaction(
      orgId,
      async () => this.importInTransaction(request),
      'board import',
    );
  }

  private async importInTransaction(
    request: ImportIssueBoardRequest,
  ): Promise<ImportIssueBoardResponse> {
    const { orgId } = request;
    const definition = request.body.board;
    const resolvedLabels = await this.resolveLabels(orgId, request.body);
    const rules = remapBoardRules({
      rules: definition.rules,
      references: definition.references,
      mapping: request.body.mapping,
      labelIds: resolvedLabels.ids,
    });
    for (const label of resolvedLabels.toCreate) {
      await this.labels.insert(label);
    }
    await this.validateRules(orgId, definition.statuses, rules);
    const board = await this.insertBoard(orgId, request);
    await this.insertRules(orgId, board.id, rules, request);
    const saved = await this.boards.findById(orgId, board.id);
    if (!saved) {
      throw new BoardImportValidationException('imported board was not stored');
    }
    await this.emitImported(orgId, saved, resolvedLabels.toCreate);
    return { board: toBoardPublic(saved) };
  }

  private async validateRules(
    orgId: string,
    statuses: readonly BoardStatus[],
    rules: readonly BoardRuleInput[],
  ): Promise<void> {
    const statusKeys = new Set(statuses.map((status) => status.key));
    const ports = {
      labels: this.labels,
      agents: this.agents,
      actors: this.actors,
      departments: this.departments,
      profiles: this.profiles,
    };
    for (const rule of rules) {
      await validateBoardRuleReferences(ports, orgId, statusKeys, parseBoardRuleInput(rule));
    }
  }

  private async insertBoard(
    orgId: string,
    request: ImportIssueBoardRequest,
  ): Promise<IssueBoardRecord> {
    const definition = request.body.board;
    const now = new Date().toISOString();
    return this.boards.insert({
      id: crypto.randomUUID(),
      orgId,
      name: (request.body.name ?? definition.name).trim(),
      description: definition.description ?? '',
      color: definition.color && definition.color !== '' ? definition.color : '#6366f1',
      icon: definition.icon && definition.icon !== '' ? definition.icon : 'square-kanban',
      status: 'active',
      archivedAt: null,
      departmentId: null,
      maxRunsPerStatus: definition.maxRunsPerStatus,
      maxConcurrentRuns: definition.maxConcurrentRuns,
      createdAt: now,
      updatedAt: now,
      statuses: definition.statuses.map((status) => ({ ...status })),
    });
  }

  private async insertRules(
    orgId: string,
    boardId: string,
    rules: readonly BoardRuleInput[],
    request: ImportIssueBoardRequest,
  ): Promise<void> {
    const createdByActorId = await this.actingActorId(orgId, request);
    for (const input of rules) {
      const parsed = parseBoardRuleInput(input);
      await this.boards.saveRule(orgId, boardId, {
        ...(parsed.name !== undefined ? { name: parsed.name } : {}),
        createdByUserId: request.actorUserId ?? null,
        createdByActorId,
        trigger: parsed.trigger,
        conditions: parsed.conditions,
        guards: parsed.guards,
        actions: parsed.actions,
        position: parsed.position,
        enabled: parsed.enabled,
      });
    }
  }

  private async emitImported(
    orgId: string,
    board: IssueBoardRecord,
    createdLabels: readonly IssueLabelInsert[],
  ): Promise<void> {
    for (const label of createdLabels) {
      const stored = await this.labels.findById(orgId, label.id);
      if (stored) {
        this.events.emit(orgId, { type: 'label', label: stored });
      }
    }
    this.events.emit(orgId, { type: 'board', board });
  }

  private async resolveLabels(orgId: string, body: ImportIssueBoardBody): Promise<ResolvedLabels> {
    const used = collectBoardRuleReferenceIds(body.board.rules);
    if (used.labels.length === 0) {
      return { ids: new Map(), toCreate: [] };
    }
    const context: LabelResolutionContext = {
      orgId,
      existing: await this.labels.listByOrg(orgId),
      refs: new Map(body.board.references.labels.map((ref) => [ref.id, ref])),
      ids: new Map(),
      toCreate: [],
      now: new Date().toISOString(),
    };
    for (const sourceId of used.labels) {
      this.resolveLabel(sourceId, body.mapping.labels[sourceId], context);
    }
    return { ids: context.ids, toCreate: context.toCreate };
  }

  private resolveLabel(
    sourceId: string,
    entry: BoardImportLabelMapping | undefined,
    context: LabelResolutionContext,
  ): void {
    const ref = context.refs.get(sourceId);
    if (entry === undefined) {
      throw new BoardImportValidationException(
        `label "${ref?.title ?? sourceId}" has no mapping — choose an existing label or create it from the export`,
      );
    }
    if (entry.mode === 'existing') {
      this.resolveExistingLabel(sourceId, ref?.title, entry.labelId, context);
      return;
    }
    this.resolveCreatedLabel(sourceId, ref, context);
  }

  private resolveExistingLabel(
    sourceId: string,
    title: string | undefined,
    labelId: string,
    context: LabelResolutionContext,
  ): void {
    const target = context.existing.find((label) => label.id === labelId);
    if (!target) {
      throw new BoardImportValidationException(
        `label "${title ?? sourceId}" maps to an unknown label: ${labelId}`,
      );
    }
    context.ids.set(sourceId, target.id);
  }

  private resolveCreatedLabel(
    sourceId: string,
    ref: BoardTransferLabelRef | undefined,
    context: LabelResolutionContext,
  ): void {
    if (ref === undefined) {
      throw new BoardImportValidationException(
        `label "${sourceId}" cannot be created because the export has no label metadata for it`,
      );
    }
    const title = ref.title.trim();
    if (title === '') {
      throw new BoardImportValidationException(
        `label "${sourceId}" cannot be created because its exported title is empty`,
      );
    }
    const duplicate =
      context.existing.find((label) => label.title.toLowerCase() === title.toLowerCase()) ??
      context.toCreate.find((label) => label.title.toLowerCase() === title.toLowerCase());
    if (duplicate) {
      context.ids.set(sourceId, duplicate.id);
      return;
    }
    const label: IssueLabelRecord = {
      id: crypto.randomUUID(),
      orgId: context.orgId,
      title,
      color: resolveLabelColor(ref.color),
      createdAt: context.now,
      updatedAt: context.now,
    };
    context.toCreate.push(label);
    context.ids.set(sourceId, label.id);
  }

  private async actingActorId(
    orgId: string,
    request: ImportIssueBoardRequest,
  ): Promise<string | null> {
    if (request.actorAgentId !== undefined && request.actorAgentId !== null) {
      return (await this.actors.findByRef(orgId, 'agent', request.actorAgentId))?.id ?? null;
    }
    if (request.actorUserId !== undefined && request.actorUserId !== null) {
      return (await this.actors.findByRef(orgId, 'user', request.actorUserId))?.id ?? null;
    }
    return null;
  }
}
