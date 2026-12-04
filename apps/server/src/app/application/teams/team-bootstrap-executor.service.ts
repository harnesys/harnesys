import { Injectable } from '@harnesys/brix';
import type {
  TeamBootstrapAgentResult,
  TeamBootstrapBoardResult,
  TeamBootstrapPolicyResult,
  TeamBootstrapUnitRef,
  TeamBootstrapUnitResult,
} from '@harnesys/contracts';
import { ActorDirectoryPort } from '../../domain/actor/actor-directory.port.ts';
import { TeamValidationException } from '../../domain/teams/team.error.ts';
import { CreateAgentUseCase } from '../agents/create-agent.use-case.ts';
import { CreateDepartmentUseCase } from '../departments/create-department.use-case.ts';
import { DepartmentMembershipService } from '../departments/department-membership.service.ts';
import { CreateEscalationPolicyUseCase } from '../escalation/create-escalation-policy.use-case.ts';
import { CreateIssueBoardUseCase } from '../issues/create-issue-board.use-case.ts';
import { SaveBoardRuleUseCase } from '../issues/save-board-rule.use-case.ts';
import { ruleInputFor } from './bootstrap-org-team.board.plan.ts';
import type { TeamBootstrapPlan } from './bootstrap-org-team.plan.ts';

export interface TeamBootstrapExecutionInput {
  orgId: string;
  plan: TeamBootstrapPlan;
  actorAgentId?: string | null;
}

export interface TeamBootstrapExecutionResult {
  units: TeamBootstrapUnitResult[];
  agents: TeamBootstrapAgentResult[];
  board: TeamBootstrapBoardResult;
  policies: TeamBootstrapPolicyResult[];
}

@Injectable()
export class TeamBootstrapExecutor {
  constructor(
    private readonly createDepartment: CreateDepartmentUseCase,
    private readonly createAgent: CreateAgentUseCase,
    private readonly memberships: DepartmentMembershipService,
    private readonly actors: ActorDirectoryPort,
    private readonly createBoard: CreateIssueBoardUseCase,
    private readonly saveBoardRule: SaveBoardRuleUseCase,
    private readonly createPolicy: CreateEscalationPolicyUseCase,
  ) {}

  async execute(input: TeamBootstrapExecutionInput): Promise<TeamBootstrapExecutionResult> {
    const { unitIdByKey, units } = await this.createUnits(input);
    const { agents, actorIdByKey } = await this.createAgents(input);
    await this.addMemberships(input, unitIdByKey, actorIdByKey);
    await this.applyLeads(input, unitIdByKey, actorIdByKey);
    const board = await this.createBoardWithRules(input, unitIdByKey, actorIdByKey);
    const policies = await this.createPolicies(input, unitIdByKey);
    return { units, agents, board, policies };
  }

  private async createUnits(input: TeamBootstrapExecutionInput): Promise<{
    unitIdByKey: Map<string, string>;
    units: TeamBootstrapUnitResult[];
  }> {
    const unitIdByKey = new Map<string, string>();
    const units: TeamBootstrapUnitResult[] = [];
    const ordered = [...input.plan.units].sort((left, right) => left.depth - right.depth);
    for (const unit of ordered) {
      const parentId = unit.parent === null ? null : resolveUnitRef(unit.parent, unitIdByKey);
      const created = await this.createDepartment.execute({
        orgId: input.orgId,
        body: {
          name: unit.name,
          kind: unit.kind,
          description: unit.description,
          parentId,
        },
      });
      unitIdByKey.set(unit.key, created.id);
      units.push({ key: unit.key, id: created.id, name: created.name });
    }
    return { unitIdByKey, units };
  }

  private async createAgents(input: TeamBootstrapExecutionInput): Promise<{
    agents: TeamBootstrapAgentResult[];
    actorIdByKey: Map<string, string>;
  }> {
    const agents: TeamBootstrapAgentResult[] = [];
    const actorIdByKey = new Map<string, string>();
    for (const agent of input.plan.agents) {
      const created = await this.createAgent.execute({
        orgId: input.orgId,
        body: agent.body,
        principal: null,
        ownerActorId: agent.ownerActorId,
      });
      const actor = await this.actors.findByRef(input.orgId, 'agent', created.id);
      if (actor === null) {
        throw new TeamValidationException(`agent actor missing for "${agent.key}"`);
      }
      actorIdByKey.set(agent.key, actor.id);
      agents.push({ key: agent.key, id: created.id, name: created.name, actorId: actor.id });
    }
    return { agents, actorIdByKey };
  }

  private async addMemberships(
    input: TeamBootstrapExecutionInput,
    unitIdByKey: ReadonlyMap<string, string>,
    actorIdByKey: ReadonlyMap<string, string>,
  ): Promise<void> {
    for (const agent of input.plan.agents) {
      if (agent.unit === null) {
        continue;
      }
      const actorId = actorIdByKey.get(agent.key);
      if (actorId === undefined) {
        throw new TeamValidationException(`agent actor missing for "${agent.key}"`);
      }
      await this.memberships.add({
        orgId: input.orgId,
        departmentId: resolveUnitRef(agent.unit, unitIdByKey),
        actorId,
        role: agent.unitRole,
        isPrimary: agent.isPrimary,
      });
    }
  }

  private async applyLeads(
    input: TeamBootstrapExecutionInput,
    unitIdByKey: ReadonlyMap<string, string>,
    actorIdByKey: ReadonlyMap<string, string>,
  ): Promise<void> {
    for (const unit of input.plan.units) {
      const leadActorId =
        unit.leadAgentKey === null ? unit.leadActorId : actorIdByKey.get(unit.leadAgentKey);
      if (leadActorId === undefined) {
        throw new TeamValidationException(`agent actor missing for lead of "${unit.key}"`);
      }
      if (leadActorId === null) {
        continue;
      }
      await this.memberships.setLead(
        input.orgId,
        resolveUnitRef({ kind: 'new', key: unit.key }, unitIdByKey),
        leadActorId,
      );
    }
  }

  private async createBoardWithRules(
    input: TeamBootstrapExecutionInput,
    unitIdByKey: ReadonlyMap<string, string>,
    actorIdByKey: ReadonlyMap<string, string>,
  ): Promise<TeamBootstrapBoardResult> {
    const departmentId =
      input.plan.board.unit === null ? null : resolveUnitRef(input.plan.board.unit, unitIdByKey);
    const created = await this.createBoard.execute({
      orgId: input.orgId,
      body: {
        name: input.plan.board.name,
        ...(input.plan.board.description !== undefined
          ? { description: input.plan.board.description }
          : {}),
        ...(input.plan.board.icon !== undefined ? { icon: input.plan.board.icon } : {}),
        ...(input.plan.board.color !== undefined ? { color: input.plan.board.color } : {}),
        departmentId,
        statuses: input.plan.board.statuses,
      },
    });
    for (const [index, rule] of input.plan.board.rules.entries()) {
      await this.saveBoardRule.execute({
        orgId: input.orgId,
        boardId: created.board.id,
        ...(input.actorAgentId !== undefined && input.actorAgentId !== null
          ? { actorAgentId: input.actorAgentId }
          : {}),
        input: ruleInputFor(rule, actorIdByKey, index),
      });
    }
    return { id: created.board.id, name: created.board.name };
  }

  private async createPolicies(
    input: TeamBootstrapExecutionInput,
    unitIdByKey: ReadonlyMap<string, string>,
  ): Promise<TeamBootstrapPolicyResult[]> {
    const policies: TeamBootstrapPolicyResult[] = [];
    for (const policy of input.plan.policies) {
      const created = await this.createPolicy.execute({
        orgId: input.orgId,
        body: {
          name: policy.name,
          departmentId: resolveUnitRef(policy.unit, unitIdByKey),
          event: policy.event,
          enabled: policy.enabled,
          steps: policy.steps,
        },
      });
      policies.push({ key: policy.key, id: created.id, name: created.name });
    }
    return policies;
  }
}

function resolveUnitRef(
  ref: TeamBootstrapUnitRef,
  unitIdByKey: ReadonlyMap<string, string>,
): string {
  if (ref.kind === 'existing') {
    return ref.departmentId;
  }
  const id = unitIdByKey.get(ref.key);
  if (id === undefined) {
    throw new TeamValidationException(`unit "${ref.key}" has not been created`);
  }
  return id;
}
