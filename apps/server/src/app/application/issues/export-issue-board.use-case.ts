import { Injectable } from '@harnesys/brix';
import type {
  BoardRuleInput,
  BoardTransferDocument,
  BoardTransferExecutionProfileRef,
  BoardTransferReferences,
} from '@harnesys/contracts';
import { BOARD_TRANSFER_FORMAT, BOARD_TRANSFER_VERSION } from '@harnesys/contracts';
import { ActorDirectoryPort } from '../../domain/actor/actor-directory.port.ts';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import { DepartmentRegistryPort } from '../../domain/department/department-registry.port.ts';
import { ExecutionProfilePort } from '../../domain/execution-profile/execution-profile.port.ts';
import { IssueBoardRepositoryPort } from '../../domain/issue/board-repository.port.ts';
import { IssueBoardNotFoundException } from '../../domain/issue/issue.error.ts';
import { IssueLabelRepositoryPort } from '../../domain/issue/label-repository.port.ts';
import { collectBoardRuleReferenceIds } from './board-transfer-mapper.ts';
import { toRulePublic } from './issue-mappers.ts';

export interface ExportIssueBoardRequest {
  orgId: string;
  boardId: string;
}

@Injectable()
export class ExportIssueBoardUseCase {
  constructor(
    private readonly boards: IssueBoardRepositoryPort,
    private readonly actors: ActorDirectoryPort,
    private readonly agents: AgentRegistryPort,
    private readonly labels: IssueLabelRepositoryPort,
    private readonly departments: DepartmentRegistryPort,
    private readonly profiles: ExecutionProfilePort,
  ) {}

  async execute(request: ExportIssueBoardRequest): Promise<BoardTransferDocument> {
    const board = await this.boards.findById(request.orgId, request.boardId);
    if (!board) {
      throw new IssueBoardNotFoundException(request.boardId);
    }
    const rules = board.rules.map((record) => {
      const { id: _id, ...input } = toRulePublic(record);
      return input;
    });
    const refs = await this.references(request.orgId, rules);
    return {
      format: BOARD_TRANSFER_FORMAT,
      version: BOARD_TRANSFER_VERSION,
      exportedAt: new Date().toISOString(),
      board: {
        name: board.name,
        description: board.description,
        color: board.color,
        icon: board.icon,
        maxRunsPerStatus: board.maxRunsPerStatus ?? 10,
        maxConcurrentRuns: board.maxConcurrentRuns ?? null,
        statuses: board.statuses.map((status) => ({ ...status })),
        rules,
        references: refs,
      },
    };
  }

  private async references(
    orgId: string,
    rules: readonly BoardRuleInput[],
  ): Promise<BoardTransferReferences> {
    const used = collectBoardRuleReferenceIds(rules);
    const [actors, agents, labels, departments, executionProfiles] = await Promise.all([
      Promise.all(
        used.actors.map(async (id) => {
          const actor = await this.actors.findById(orgId, id);
          if (actor === null) {
            return {
              id,
              kind: 'user' as const,
              displayName: 'Removed actor',
              missing: true,
            };
          }
          return {
            id,
            kind: actor.kind,
            displayName: actor.displayName,
            handle: actor.handle,
            agentId: actor.kind === 'agent' ? actor.refId : null,
          };
        }),
      ),
      Promise.all(
        used.agents.map(async (id) => {
          const agent = await this.agents.findById(orgId, id);
          if (agent === undefined) {
            return { id, name: 'Removed agent', missing: true };
          }
          return { id, name: agent.name, role: agent.role };
        }),
      ),
      Promise.all(
        used.labels.map(async (id) => {
          const label = await this.labels.findById(orgId, id);
          if (label === undefined) {
            return { id, title: 'Removed label', color: '#94a3b8', missing: true };
          }
          return { id, title: label.title, color: label.color };
        }),
      ),
      Promise.all(
        used.departments.map(async (id) => {
          const department = await this.departments.findById(orgId, id);
          if (department === undefined) {
            return { id, name: 'Removed unit', missing: true };
          }
          return { id, name: department.name };
        }),
      ),
      Promise.all(
        used.executionProfiles.map(async (id): Promise<BoardTransferExecutionProfileRef> => {
          const profile = await this.profiles.findById(orgId, id);
          if (profile === undefined) {
            return { id, name: 'Removed profile', missing: true };
          }
          return { id, name: profile.name };
        }),
      ),
    ]);
    return { actors, agents, labels, departments, executionProfiles };
  }
}
