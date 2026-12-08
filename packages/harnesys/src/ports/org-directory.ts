import type {
  ActorKind,
  ActorPresence,
  ActorStatus,
  ActorUnitRole,
  DepartmentKind,
} from '@harnesys/contracts';
import type { CapabilityScope } from '../domain/pack.ts';

export interface DirectoryActorRef {
  id: string;
  kind: ActorKind;
  displayName: string;
  handle: string | null;
  status: ActorStatus;
  presence: ActorPresence;
  lastSeenAt: string | null;
  agentId: string | null;
}

export interface DirectoryUnitMembership {
  id: string;
  name: string;
  role: ActorUnitRole;
  isPrimary: boolean;
}

export interface DirectoryActorRow extends DirectoryActorRef {
  units: DirectoryUnitMembership[];
  owner: DirectoryActorRef | null;
  ownerActorId: string | null;
  openAssignments: number | null;
}

export interface DirectoryUnitRow {
  id: string;
  name: string;
  kind: DepartmentKind;
  parentId: string | null;
  lead: DirectoryActorRef | null;
  memberCount: number;
}

export interface DirectoryListQuery {
  query?: string;
  kind?: ActorKind;
  departmentId?: string;
  includeDelegates?: boolean;
}

export interface DirectoryOwnerHealth {
  activePeople: number;
  agentsWithoutOwner: number;
  agentsWithUnresolvedOwner: number;
}

export interface DirectoryListing {
  actors: DirectoryActorRow[];
  units: DirectoryUnitRow[];
  ownerHealth: DirectoryOwnerHealth;
  warnings: string[];
  truncated: boolean;
}

export interface DirectoryChartActor {
  id: string;
  kind: ActorKind;
  displayName: string;
  status: ActorStatus;
  agentId: string | null;
}

export interface DirectoryChartNode {
  id: string;
  name: string;
  kind: DepartmentKind;
  parentId: string | null;
  lead: DirectoryChartActor | null;
  memberCount: number;
  agentCount: number;
  agentsWithoutOwner: number;
  children: DirectoryChartNode[];
}

export interface DirectoryChart {
  roots: DirectoryChartNode[];
  totalUnits: number;
  truncated: boolean;
}

export interface DirectoryChartQuery {
  departmentId?: string;
  includeDelegates?: boolean;
}

export interface DirectoryUnitMember {
  actor: DirectoryActorRef;
  role: ActorUnitRole;
  isPrimary: boolean;
}

export interface DirectoryUnitDetail {
  unit: {
    id: string;
    name: string;
    kind: DepartmentKind;
    description: string;
    parentId: string | null;
  };
  lead: DirectoryActorRef | null;
  members: DirectoryUnitMember[];
  parentChain: DirectoryUnitRow[];
  warning?: string;
}

export interface DirectoryTeamMember {
  actor: DirectoryActorRef;
  role: ActorUnitRole;
}

export interface DirectoryTeamUnit {
  id: string;
  name: string;
  lead: DirectoryActorRef | null;
}

export interface DirectoryTeamCard {
  actor: DirectoryActorRef;
  unit: DirectoryTeamUnit | null;
  teammates: DirectoryTeamMember[];
  parent: DirectoryTeamUnit | null;
  owner: DirectoryActorRef | null;
  ownerConfigured: boolean;
}

export interface DirectoryPort {
  list(scope: CapabilityScope, query: DirectoryListQuery): Promise<DirectoryListing>;
  getUnit(scope: CapabilityScope, departmentId: string): Promise<DirectoryUnitDetail>;
  teamCard(orgId: string, agentId: string): Promise<DirectoryTeamCard | null>;
  chart(scope: CapabilityScope, query: DirectoryChartQuery): Promise<DirectoryChart>;
}
