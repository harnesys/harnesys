import { Injectable } from '@harnesys/brix';
import type { CreateIssueBoardBody, CreateIssueBoardResponse } from '@harnesys/contracts';
import { BOARD_TEMPLATES } from '@harnesys/contracts';
import { DepartmentNotFoundException } from '../../domain/department/department.error.ts';
import { DepartmentRegistryPort } from '../../domain/department/department-registry.port.ts';
import { BoardValidationException } from '../../domain/issue/board.error.ts';
import type { IssueBoardInsert } from '../../domain/issue/board.ts';
import { IssueBoardRepositoryPort } from '../../domain/issue/board-repository.port.ts';
import { validateStatuses } from '../../domain/issue/board-validation.ts';
import { IssueEventsPort } from '../../domain/issue/issue-events.port.ts';
import { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import { toBoardPublic } from './issue-mappers.ts';

export interface CreateIssueBoardRequest {
  orgId: string;
  body: CreateIssueBoardBody;
}

@Injectable()
export class CreateIssueBoardUseCase {
  constructor(
    private readonly boards: IssueBoardRepositoryPort,
    private readonly departments: DepartmentRegistryPort,
    private readonly events: IssueEventsPort,
    private readonly transactions: OrgTransactionPort,
  ) {}

  async execute(request: CreateIssueBoardRequest): Promise<CreateIssueBoardResponse> {
    return this.transactions.runInTransaction(request.orgId, async () => {
      const departmentId = await this.resolveDepartment(request.orgId, request.body.departmentId);
      const now = new Date().toISOString();
      const template = request.body.template ? BOARD_TEMPLATES[request.body.template] : undefined;
      const statuses = request.body.statuses
        ? request.body.statuses.map((status) => ({ ...status }))
        : (template?.statuses ?? []).map((status) => ({ ...status }));
      const statusIssues = validateStatuses(statuses);
      if (statusIssues.length > 0) {
        throw new BoardValidationException(statusIssues);
      }
      const record: IssueBoardInsert = {
        id: crypto.randomUUID(),
        orgId: request.orgId,
        name: request.body.name,
        description: request.body.description ?? template?.description ?? '',
        color: request.body.color ?? template?.color ?? '#6366f1',
        icon: request.body.icon ?? template?.icon ?? 'square-kanban',
        status: 'active',
        archivedAt: null,
        departmentId,
        ...(request.body.maxRunsPerStatus !== undefined
          ? { maxRunsPerStatus: request.body.maxRunsPerStatus }
          : {}),
        ...(request.body.maxConcurrentRuns !== undefined
          ? { maxConcurrentRuns: request.body.maxConcurrentRuns }
          : {}),
        createdAt: now,
        updatedAt: now,
        statuses,
      };
      const board = await this.boards.insert(record);
      this.events.emit(request.orgId, { type: 'board', board });
      return { board: toBoardPublic(board) };
    });
  }

  private async resolveDepartment(
    orgId: string,
    departmentId: string | null | undefined,
  ): Promise<string | null> {
    if (departmentId === undefined || departmentId === null) {
      return null;
    }
    const department = await this.departments.findById(orgId, departmentId);
    if (!department) {
      throw new DepartmentNotFoundException(departmentId);
    }
    return department.id;
  }
}
