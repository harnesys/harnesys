import { Injectable } from '@harnesys/brix';
import type { GetIssueBoardResponse, UpdateIssueBoardBody } from '@harnesys/contracts';
import { DepartmentNotFoundException } from '../../domain/department/department.error.ts';
import { DepartmentRegistryPort } from '../../domain/department/department-registry.port.ts';
import type { IssueBoardPatch } from '../../domain/issue/board.ts';
import { IssueBoardRepositoryPort } from '../../domain/issue/board-repository.port.ts';
import {
  IssueBoardArchivedException,
  IssueBoardNotFoundException,
} from '../../domain/issue/issue.error.ts';
import { IssueEventsPort } from '../../domain/issue/issue-events.port.ts';
import { toBoardPublic } from './issue-mappers.ts';

export interface UpdateIssueBoardRequest {
  orgId: string;
  boardId: string;
  body: UpdateIssueBoardBody;
}

@Injectable()
export class UpdateIssueBoardUseCase {
  constructor(
    private readonly boards: IssueBoardRepositoryPort,
    private readonly departments: DepartmentRegistryPort,
    private readonly events: IssueEventsPort,
  ) {}

  async execute(request: UpdateIssueBoardRequest): Promise<GetIssueBoardResponse> {
    const board = await this.boards.findById(request.orgId, request.boardId);
    if (!board) {
      throw new IssueBoardNotFoundException(request.boardId);
    }
    if (board.status === 'archived') {
      throw new IssueBoardArchivedException(board.id);
    }
    const patch: IssueBoardPatch = { updatedAt: new Date().toISOString() };
    if (request.body.name !== undefined) {
      patch.name = request.body.name;
    }
    if (request.body.description !== undefined) {
      patch.description = request.body.description;
    }
    if (request.body.color !== undefined) {
      patch.color = request.body.color;
    }
    if (request.body.icon !== undefined) {
      patch.icon = request.body.icon;
    }
    if (request.body.departmentId !== undefined) {
      patch.departmentId = await this.resolveDepartment(request.orgId, request.body.departmentId);
    }
    if (request.body.maxRunsPerStatus !== undefined) {
      patch.maxRunsPerStatus = request.body.maxRunsPerStatus;
    }
    if (request.body.maxConcurrentRuns !== undefined) {
      patch.maxConcurrentRuns = request.body.maxConcurrentRuns;
    }
    const updated = await this.boards.update(request.orgId, board.id, patch);
    this.events.emit(request.orgId, { type: 'board', board: updated });
    return { board: toBoardPublic(updated) };
  }

  private async resolveDepartment(
    orgId: string,
    departmentId: string | null,
  ): Promise<string | null> {
    if (departmentId === null) {
      return null;
    }
    const department = await this.departments.findById(orgId, departmentId);
    if (!department) {
      throw new DepartmentNotFoundException(departmentId);
    }
    return department.id;
  }
}
