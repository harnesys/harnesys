import type {
  DepartmentChainMode,
  DepartmentChainStatus,
  DepartmentKind,
} from '@harnesys/contracts';
import type { ActorRecord } from '../actor/actor.ts';
import type { DepartmentMemberRecord, DepartmentRecord } from './department.ts';

export const DEPARTMENT_CHAIN_MAX_DEPTH = 20;

export interface DepartmentChainInput {
  departments: readonly DepartmentRecord[];
  memberships: readonly DepartmentMemberRecord[];
  actors: readonly ActorRecord[];
  startDepartmentId: string;
  mode: DepartmentChainMode;
}

export interface DepartmentChainUnit {
  id: string;
  name: string;
  kind: DepartmentKind;
}

export interface DepartmentChainStep {
  unit: DepartmentChainUnit;
  lead: ActorRecord | null;
  deputy: ActorRecord | null;
  status: DepartmentChainStatus;
}

export interface DepartmentChainIssue {
  code: 'cycle' | 'leaderless' | 'departed-lead';
  departmentId: string;
  message: string;
}

export interface DepartmentChain {
  departmentId: string;
  mode: DepartmentChainMode;
  steps: DepartmentChainStep[];
  resolved: ActorRecord | null;
  issues: DepartmentChainIssue[];
}

interface UnitState {
  lead: ActorRecord | null;
  deputy: ActorRecord | null;
  status: DepartmentChainStatus;
}

export function resolveDepartmentChain(input: DepartmentChainInput): DepartmentChain {
  const departments = new Map(input.departments.map((unit) => [unit.id, unit]));
  const memberships = groupMemberships(input.memberships);
  const actors = new Map(input.actors.map((actor) => [actor.id, actor]));
  const steps: DepartmentChainStep[] = [];
  const issues: DepartmentChainIssue[] = [];
  const visited = new Set<string>();
  let resolved: ActorRecord | null = null;
  let current = departments.get(input.startDepartmentId) ?? null;
  while (current !== null && steps.length <= DEPARTMENT_CHAIN_MAX_DEPTH) {
    if (visited.has(current.id)) {
      steps.push({
        unit: unitRef(current),
        lead: null,
        deputy: null,
        status: 'cycle',
      });
      issues.push({
        code: 'cycle',
        departmentId: current.id,
        message: `Unit ${current.name} is part of a parent cycle; break the cycle before relying on the chain`,
      });
      break;
    }
    visited.add(current.id);
    const state = unitState(current.id, memberships, actors);
    steps.push({ unit: unitRef(current), ...state });
    if (state.status === 'leaderless') {
      issues.push({
        code: 'leaderless',
        departmentId: current.id,
        message: `Unit ${current.name} has no active lead; set a lead or deputy`,
      });
    }
    if (state.status === 'departed-lead') {
      issues.push({
        code: 'departed-lead',
        departmentId: current.id,
        message: `Unit ${current.name} is still led by a departed actor; set a new lead`,
      });
    }
    if (resolved === null) {
      resolved = eligibleActor(state, input.mode);
    }
    current = current.parentId === null ? null : (departments.get(current.parentId) ?? null);
  }
  return {
    departmentId: input.startDepartmentId,
    mode: input.mode,
    steps,
    resolved,
    issues,
  };
}

export function primaryDepartmentIdOf(
  memberships: readonly DepartmentMemberRecord[],
  actorId: string,
): string | null {
  const primary = memberships.find((member) => member.actorId === actorId && member.isPrimary);
  return primary?.departmentId ?? null;
}

function groupMemberships(
  memberships: readonly DepartmentMemberRecord[],
): Map<string, DepartmentMemberRecord[]> {
  const grouped = new Map<string, DepartmentMemberRecord[]>();
  for (const member of memberships) {
    const list = grouped.get(member.departmentId) ?? [];
    list.push(member);
    grouped.set(member.departmentId, list);
  }
  return grouped;
}

function unitState(
  departmentId: string,
  memberships: Map<string, DepartmentMemberRecord[]>,
  actors: Map<string, ActorRecord>,
): UnitState {
  const rows = memberships.get(departmentId) ?? [];
  const leadRow = rows.find((member) => member.role === 'lead');
  const lead = leadRow === undefined ? null : (actors.get(leadRow.actorId) ?? null);
  const deputy =
    rows
      .filter((member) => member.role === 'deputy')
      .sort(
        (left, right) =>
          left.joinedAt.localeCompare(right.joinedAt) || left.actorId.localeCompare(right.actorId),
      )
      .map((member) => actors.get(member.actorId))
      .find((actor): actor is ActorRecord => actor?.status === 'active') ?? null;
  const status = statusOf(lead);
  return { lead, deputy, status };
}

function statusOf(lead: ActorRecord | null): DepartmentChainStatus {
  if (lead === null) {
    return 'leaderless';
  }
  if (lead.status === 'departed') {
    return 'departed-lead';
  }
  if (lead.status !== 'active') {
    return 'leaderless';
  }
  return 'active';
}

function eligibleActor(state: UnitState, mode: DepartmentChainMode): ActorRecord | null {
  const { lead, deputy } = state;
  if (mode === 'accountable') {
    if (lead?.kind === 'user' && lead.status === 'active') {
      return lead;
    }
    return deputy?.kind === 'user' && deputy.status === 'active' ? deputy : null;
  }
  if (lead?.status === 'active') {
    return lead;
  }
  return deputy?.status === 'active' ? deputy : null;
}

function unitRef(unit: DepartmentRecord): DepartmentChainUnit {
  return { id: unit.id, name: unit.name, kind: unit.kind };
}
