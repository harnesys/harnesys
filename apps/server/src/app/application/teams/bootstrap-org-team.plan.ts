import type {
  AgentPresetBody,
  BoardStatus,
  CreateAgentBody,
  DepartmentKind,
  DepartmentMemberRole,
  EscalationEventKind,
  EscalationStepInput,
  PresetBoardRule,
  TeamBootstrapBody,
  TeamBootstrapUnitInput,
  TeamBootstrapUnitRef,
} from '@harnesys/contracts';
import { TEAM_BOOTSTRAP_MAX_DEPTH } from '@harnesys/contracts';
import type { ToolPackIndex } from 'harnesys';
import type { DepartmentRecord } from '../../domain/department/department.ts';
import { TeamValidationException } from '../../domain/teams/team.error.ts';
import { planAgents } from './bootstrap-org-team.agents.plan.ts';
import { planBoard } from './bootstrap-org-team.board.plan.ts';
import { planPolicies } from './bootstrap-org-team.policy.plan.ts';
import {
  assertUnitRef,
  type TeamBootstrapUnitIndex,
  unitIndex,
  unitRefKey,
} from './bootstrap-org-team.unit-index.ts';

export interface TeamBootstrapPlanUnit {
  key: string;
  name: string;
  kind: DepartmentKind;
  description: string;
  parent: TeamBootstrapUnitRef | null;
  leadAgentKey: string | null;
  leadActorId: string | null;
  depth: number;
}

export interface TeamBootstrapPlanAgent {
  key: string;
  name: string;
  ownerActorId: string | null;
  unit: TeamBootstrapUnitRef | null;
  unitRole: DepartmentMemberRole;
  isPrimary: boolean;
  body: CreateAgentBody;
}

export interface TeamBootstrapPlanBoard {
  name: string;
  description?: string;
  icon?: string;
  color?: string;
  unit: TeamBootstrapUnitRef | null;
  statuses: BoardStatus[];
  rules: PresetBoardRule[];
}

export interface TeamBootstrapPlanPolicy {
  key: string;
  name: string;
  event: EscalationEventKind;
  unit: TeamBootstrapUnitRef;
  enabled: boolean;
  steps: EscalationStepInput[];
}

export interface TeamBootstrapPlan {
  units: TeamBootstrapPlanUnit[];
  agents: TeamBootstrapPlanAgent[];
  board: TeamBootstrapPlanBoard;
  policies: TeamBootstrapPlanPolicy[];
  warnings: string[];
}

export interface TeamBootstrapPlanInput {
  body: TeamBootstrapBody;
  existingUnits: readonly DepartmentRecord[];
  existingAgentNames: ReadonlySet<string>;
  presets: ReadonlyMap<string, AgentPresetBody>;
  knownOwnerActorIds: ReadonlySet<string>;
  knownSourceIds: ReadonlySet<string>;
  toolPackIndex: ToolPackIndex;
}

export function planBootstrapTeam(input: TeamBootstrapPlanInput): TeamBootstrapPlan {
  const index = unitIndex(input.body, input.existingUnits);
  const newByKey = new Map<string, TeamBootstrapUnitInput>();
  for (const unit of input.body.units) {
    if (newByKey.has(unit.key)) {
      throw new TeamValidationException(`duplicate unit key "${unit.key}"`);
    }
    newByKey.set(unit.key, unit);
  }
  const unitNames = new Set(input.existingUnits.map((unit) => unit.name));
  for (const unit of input.body.units) {
    if (unitNames.has(unit.name)) {
      throw new TeamValidationException(`unit name "${unit.name}" already exists or repeats`);
    }
    unitNames.add(unit.name);
    assertUnitRef(unit.parent, 'unit parent', index);
  }
  const depthByKey = new Map<string, number>();
  for (const unit of input.body.units) {
    depthOfNewUnit(unit.key, index, depthByKey, new Set());
  }
  const agentKeys = new Set(input.body.agents.map((agent) => agent.key));
  if (agentKeys.size !== input.body.agents.length) {
    throw new TeamValidationException('agent keys must be unique');
  }
  const agents = planAgents(input);
  for (const agent of agents) {
    if (agent.unit !== null) {
      assertUnitRef(agent.unit, `agent ${agent.key} unit`, index);
    }
  }
  const units = input.body.units.map((unit) => ({
    key: unit.key,
    name: unit.name,
    kind: unit.kind,
    description: unit.description ?? '',
    parent: unit.parent ?? null,
    leadAgentKey: unit.leadAgentKey ?? null,
    leadActorId: unit.leadActorId ?? null,
    depth: depthByKey.get(unit.key) ?? 1,
  }));
  assertUnitLeads(units, agents);
  const warnings = planWarnings(units, agents);
  const board = planBoard(input.body, agentKeys, index);
  const policies = planPolicies(input.body, index, board.statuses);
  return { units, agents, board, policies, warnings };
}

function depthOfNewUnit(
  key: string,
  index: TeamBootstrapUnitIndex,
  cache: Map<string, number>,
  visiting: Set<string>,
): number {
  const cached = cache.get(key);
  if (cached !== undefined) {
    return cached;
  }
  if (visiting.has(key)) {
    throw new TeamValidationException(`unit parent cycle at "${key}"`);
  }
  visiting.add(key);
  const unit = index.newByKey.get(key);
  if (unit === undefined) {
    throw new TeamValidationException(`unknown unit key "${key}"`);
  }
  let parentDepth = 0;
  if (unit.parent !== undefined) {
    parentDepth =
      unit.parent.kind === 'new'
        ? depthOfNewUnit(unit.parent.key, index, cache, visiting)
        : depthOfExistingUnit(unit.parent.departmentId, index, cache, new Set());
  }
  const depth = parentDepth + 1;
  if (depth > TEAM_BOOTSTRAP_MAX_DEPTH) {
    throw new TeamValidationException(
      `unit "${key}" depth ${depth} exceeds ${TEAM_BOOTSTRAP_MAX_DEPTH}`,
    );
  }
  visiting.delete(key);
  cache.set(key, depth);
  return depth;
}

function depthOfExistingUnit(
  id: string,
  index: TeamBootstrapUnitIndex,
  cache: Map<string, number>,
  visiting: Set<string>,
): number {
  const cached = cache.get(id);
  if (cached !== undefined) {
    return cached;
  }
  if (visiting.has(id)) {
    throw new TeamValidationException(`existing unit hierarchy has a cycle at ${id}`);
  }
  visiting.add(id);
  const unit = index.existingById.get(id);
  if (unit === undefined) {
    throw new TeamValidationException(`unknown existing unit ${id}`);
  }
  const parentDepth =
    unit.parentId === null
      ? 0
      : depthOfExistingUnit(unit.parentId, index, cache, new Set(visiting));
  const depth = parentDepth + 1;
  if (depth > TEAM_BOOTSTRAP_MAX_DEPTH) {
    throw new TeamValidationException(
      `existing unit ${id} depth ${depth} exceeds ${TEAM_BOOTSTRAP_MAX_DEPTH}`,
    );
  }
  visiting.delete(id);
  cache.set(id, depth);
  return depth;
}

function assertUnitLeads(
  units: readonly TeamBootstrapPlanUnit[],
  agents: readonly TeamBootstrapPlanAgent[],
): void {
  const leadAgentsByUnit = collectLeadAgents(agents);
  for (const unit of units) {
    assertUnitLead(unit, agents, leadAgentsByUnit);
  }
}

function collectLeadAgents(agents: readonly TeamBootstrapPlanAgent[]): Map<string, string> {
  const leads = new Map<string, string>();
  for (const agent of agents) {
    if (agent.unitRole !== 'lead' || agent.unit === null) {
      continue;
    }
    const key = unitRefKey(agent.unit);
    const existing = leads.get(key);
    if (existing !== undefined) {
      throw new TeamValidationException(
        `unit ${key} has more than one lead agent (${existing}, ${agent.key})`,
      );
    }
    leads.set(key, agent.key);
  }
  return leads;
}

function assertUnitLead(
  unit: TeamBootstrapPlanUnit,
  agents: readonly TeamBootstrapPlanAgent[],
  leadAgentsByUnit: ReadonlyMap<string, string>,
): void {
  if (unit.leadAgentKey !== null && unit.leadActorId !== null) {
    throw new TeamValidationException(
      `unit "${unit.key}" takes leadAgentKey or leadActorId, not both`,
    );
  }
  const memberLead = leadAgentsByUnit.get(unitRefKey({ kind: 'new', key: unit.key }));
  if (unit.leadAgentKey !== null) {
    assertLeadAgent(unit, agents, memberLead);
  }
  if (unit.leadActorId !== null && memberLead !== undefined) {
    throw new TeamValidationException(
      `unit "${unit.key}" leadActorId conflicts with agent "${memberLead}" unitRole lead`,
    );
  }
}

function assertLeadAgent(
  unit: TeamBootstrapPlanUnit,
  agents: readonly TeamBootstrapPlanAgent[],
  memberLead: string | undefined,
): void {
  if (memberLead !== undefined && memberLead !== unit.leadAgentKey) {
    throw new TeamValidationException(
      `unit "${unit.key}" lead conflicts with agent "${memberLead}" unitRole lead`,
    );
  }
  if (!agents.some((agent) => agent.key === unit.leadAgentKey)) {
    throw new TeamValidationException(
      `unit "${unit.key}" leadAgentKey references unknown agent "${unit.leadAgentKey}"`,
    );
  }
}

function planWarnings(
  units: readonly TeamBootstrapPlanUnit[],
  agents: readonly TeamBootstrapPlanAgent[],
): string[] {
  const warnings: string[] = [];
  const memberLeads = new Set(
    agents
      .filter((agent) => agent.unitRole === 'lead' && agent.unit?.kind === 'new')
      .map((agent) => (agent.unit?.kind === 'new' ? agent.unit.key : '')),
  );
  for (const unit of units) {
    if (unit.leadAgentKey === null && unit.leadActorId === null && !memberLeads.has(unit.key)) {
      warnings.push(`unit "${unit.key}" has no lead`);
    }
  }
  for (const agent of agents) {
    if (agent.ownerActorId === null) {
      warnings.push(`agent "${agent.key}" has no owner`);
    }
  }
  return warnings;
}
