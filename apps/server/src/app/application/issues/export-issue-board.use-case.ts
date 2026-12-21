import { Injectable } from '@harnesys/brix';
import type {
  BoardRuleInput,
  BoardTransferDocument,
  BoardTransferDocumentV1,
  BoardTransferDocumentV2,
  BoardTransferExecutionProfileRef,
  BoardTransferReferences,
  BoardTransferWorkflowSnapshot,
} from '@harnesys/contracts';
import {
  BOARD_TRANSFER_FORMAT,
  BOARD_TRANSFER_VERSION,
  BOARD_TRANSFER_VERSION_V2,
} from '@harnesys/contracts';
import { ActorDirectoryPort } from '../../domain/actor/actor-directory.port.ts';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import { DepartmentRegistryPort } from '../../domain/department/department-registry.port.ts';
import { ExecutionProfilePort } from '../../domain/execution-profile/execution-profile.port.ts';
import { IssueBoardRepositoryPort } from '../../domain/issue/board-repository.port.ts';
import { IssueBoardNotFoundException } from '../../domain/issue/issue.error.ts';
import { IssueExportValidationException } from '../../domain/issue/issue-export.error.ts';
import { IssueLabelRepositoryPort } from '../../domain/issue/label-repository.port.ts';
import {
  toWorkflowTransferSnapshot,
  WorkflowDefinitionLookupPort,
} from '../../domain/issue/workflow-board.port.ts';
import {
  collectBoardRuleReferenceIds,
  collectBoardRuleWorkflowIds,
} from './board-transfer-mapper.ts';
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
    private readonly workflows?: WorkflowDefinitionLookupPort,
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
    const workflowIds = collectBoardRuleWorkflowIds(rules);
    const base = {
      format: BOARD_TRANSFER_FORMAT as typeof BOARD_TRANSFER_FORMAT,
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
    if (workflowIds.length === 0) {
      const doc: BoardTransferDocumentV1 = { ...base, version: BOARD_TRANSFER_VERSION };
      return doc;
    }
    const snapshots = await this.workflowSnapshots(request.orgId, workflowIds, rules);
    const doc: BoardTransferDocumentV2 = {
      ...base,
      version: BOARD_TRANSFER_VERSION_V2,
      workflows: snapshots,
    };
    return doc;
  }

  private async workflowSnapshots(
    orgId: string,
    workflowIds: readonly string[],
    rules: readonly BoardRuleInput[],
  ): Promise<BoardTransferWorkflowSnapshot[]> {
    const workflows = this.workflows;
    if (workflows === undefined) {
      throw new IssueExportValidationException(
        'board uses run_workflow actions but workflow lookup is not configured',
      );
    }
    const snapshots: BoardTransferWorkflowSnapshot[] = [];
    for (const workflowId of workflowIds) {
      const pinned = pinnedWorkflowVersion(rules, workflowId);
      const resolved = await workflows.resolvePublished({
        orgId,
        workflowId,
        ...(pinned === undefined ? {} : { versionNumber: pinned }),
      });
      if (resolved === undefined) {
        throw new IssueExportValidationException(
          `board references workflow ${workflowId} that is missing or not published; publish it or remove the run_workflow action before exporting`,
        );
      }
      snapshots.push(toWorkflowTransferSnapshot(resolved));
    }
    return snapshots;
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

function pinnedWorkflowVersion(
  rules: readonly BoardRuleInput[],
  workflowId: string,
): number | undefined {
  const versions = new Set<number>();
  for (const rule of rules) {
    for (const action of rule.actions) {
      if (
        action.type === 'run_workflow' &&
        action.workflowId === workflowId &&
        action.workflowVersion !== undefined
      ) {
        versions.add(action.workflowVersion);
      }
    }
  }
  return versions.size === 1 ? [...versions][0] : undefined;
}
