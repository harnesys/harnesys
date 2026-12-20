import { Injectable } from '@harnesys/brix';
import { maxConcurrentRunsOf } from '../../domain/agent/agent.ts';
import type { PlacementTrigger } from '../../domain/fleet/pending-placement.ts';
import { RunAdmissionPort } from '../../domain/fleet/run-admission.port.ts';
import {
  columnScopeId,
  type RunCapacityDecision,
  type RunCapacityScope,
} from '../../domain/fleet/run-capacity.ts';
import { IssueBoardRepositoryPort } from '../../domain/issue/board-repository.port.ts';
import { IssueRepositoryPort } from '../../domain/issue/issue-repository.port.ts';
import { OrgMachineStore } from '../../domain/machine/org-machine-store.port.ts';
import { OrgSettingsPort } from '../../domain/skills/org-settings.port.ts';

export interface RunCapacityAgent {
  id: string;
  name: string;
  config: Record<string, unknown>;
}

export interface AdmitRunCapacityInput {
  orgId: string;
  runId: string;
  agent: RunCapacityAgent;
  trigger: PlacementTrigger;
  extraScopes?: readonly RunCapacityScope[];
}

interface BoardScope {
  boardId: string;
  boardLabel: string;
  boardLimit: number | null;
  statusKey: string;
  statusLabel: string;
  statusLimit: number | null;
}

@Injectable()
export class AdmitRunCapacityUseCase {
  constructor(
    private readonly settings: OrgSettingsPort,
    private readonly orgs: OrgMachineStore,
    private readonly issues: IssueRepositoryPort,
    private readonly boards: IssueBoardRepositoryPort,
    private readonly admission: RunAdmissionPort,
  ) {}

  async execute(input: AdmitRunCapacityInput): Promise<RunCapacityDecision> {
    const boardScope = await this.boardScopeOf(input);
    const settings = await this.settings.load(input.orgId);
    return await this.admission.admit({
      orgId: input.orgId,
      runId: input.runId,
      agentId: input.agent.id,
      boardId: boardScope?.boardId ?? null,
      statusKey: boardScope?.statusKey ?? null,
      scopes: [
        ...capacityScopes({
          orgId: input.orgId,
          orgLabel: this.orgs.get(input.orgId)?.name ?? input.orgId,
          orgLimit: settings.maxConcurrentRuns,
          agent: input.agent,
          boardScope,
        }),
        ...(input.extraScopes ?? []),
      ],
    });
  }

  private async boardScopeOf(input: AdmitRunCapacityInput): Promise<BoardScope | null> {
    if (input.trigger.kind !== 'issue') {
      return null;
    }
    const issue = await this.issues.findById(input.orgId, input.trigger.id);
    if (issue === undefined) {
      return null;
    }
    const board = await this.boards.findById(input.orgId, issue.boardId);
    if (board === undefined) {
      return null;
    }
    const status = board.statuses.find((row) => row.key === issue.statusKey);
    if (status === undefined) {
      return {
        boardId: board.id,
        boardLabel: board.name,
        boardLimit: board.maxConcurrentRuns ?? null,
        statusKey: issue.statusKey,
        statusLabel: issue.statusKey,
        statusLimit: null,
      };
    }
    return {
      boardId: board.id,
      boardLabel: board.name,
      boardLimit: board.maxConcurrentRuns ?? null,
      statusKey: status.key,
      statusLabel: status.label,
      statusLimit: status.maxConcurrentRuns ?? null,
    };
  }
}

interface CapacityScopeInput {
  orgId: string;
  orgLabel: string;
  orgLimit: number | null;
  agent: RunCapacityAgent;
  boardScope: BoardScope | null;
}

function capacityScopes(input: CapacityScopeInput): RunCapacityScope[] {
  const scopes: RunCapacityScope[] = [
    { kind: 'organization', id: input.orgId, label: input.orgLabel, limit: input.orgLimit },
    {
      kind: 'agent',
      id: input.agent.id,
      label: input.agent.name,
      limit: maxConcurrentRunsOf(input.agent.config),
    },
  ];
  if (input.boardScope === null) {
    return scopes;
  }
  scopes.push({
    kind: 'board',
    id: input.boardScope.boardId,
    label: input.boardScope.boardLabel,
    limit: input.boardScope.boardLimit,
  });
  scopes.push({
    kind: 'column',
    id: columnScopeId(input.boardScope.boardId, input.boardScope.statusKey),
    label: input.boardScope.statusLabel,
    limit: input.boardScope.statusLimit,
  });
  return scopes;
}
