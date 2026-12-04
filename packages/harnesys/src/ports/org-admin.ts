import type {
  ActorRef,
  AddDepartmentMemberBody,
  CreateDepartmentBody,
  CreateEscalationPolicyBody,
  DepartmentChainMode,
  DepartmentChainResponse,
  DepartmentPublic,
  EscalationEventPublic,
  EscalationPolicyPreviewResponse,
  EscalationPolicyPublic,
  IssueBoardPublic,
  ListEscalationEventsQuery,
  TeamBootstrapBody,
  TeamBootstrapResult,
  UpdateDepartmentBody,
  UpdateDepartmentMemberBody,
  UpdateEscalationPolicyBody,
} from '@harnesys/contracts';
import type { CapabilityScope } from '../domain/pack.ts';

export type OrgMemberRole = 'owner' | 'admin' | 'operator' | 'viewer';
export type OrgMemberAccountRole = OrgMemberRole | 'custom';

export interface OrgUnitUpdateInput extends UpdateDepartmentBody {
  departmentId: string;
}

export interface OrgUnitDeleteInput {
  departmentId: string;
  confirm: boolean;
}

export interface OrgUnitMemberAddInput extends AddDepartmentMemberBody {
  departmentId: string;
}

export interface OrgUnitMemberUpdateInput extends UpdateDepartmentMemberBody {
  departmentId: string;
  actorId: string;
}

export interface OrgUnitMemberRemoveInput {
  departmentId: string;
  actorId: string;
}

export interface OrgUnitChainInput {
  departmentId: string;
  mode: DepartmentChainMode;
}

export interface OrgActorPrimaryUnitInput {
  actorId: string;
  departmentId: string | null;
}

export interface OrgActorPrimaryUnitResult {
  actorId: string;
  departmentId: string | null;
}

export interface OrgMemberRow {
  userId: string;
  login: string;
  name: string;
  color: string | null;
  role: OrgMemberAccountRole;
  capabilities: string[];
  updatedAt: string;
}

export interface OrgMemberUpdateInput {
  userId: string;
  role?: OrgMemberRole;
  capabilities?: string[];
}

export interface OrgMemberUpdateResult {
  userId: string;
  role: OrgMemberAccountRole;
  capabilities: string[];
  updatedAt: string;
}

export interface OrgMemberRemoveInput {
  userId: string;
  confirm: boolean;
  acknowledge?: boolean;
}

export interface OrgAgentOwnerInput {
  agentId: string;
  ownerActorId: string | null;
}

export interface OrgAgentOwnerResult {
  agentId: string;
  ownerActorId: string | null;
  owner: ActorRef | null;
}

export interface OrgBoardUnitInput {
  boardId: string;
  departmentId: string | null;
}

export interface OrgEscalationPolicyDeleteInput {
  policyId: string;
  confirm: boolean;
}

export interface OrgAdminPort {
  unitCreate(scope: CapabilityScope, body: CreateDepartmentBody): Promise<DepartmentPublic>;
  unitUpdate(scope: CapabilityScope, input: OrgUnitUpdateInput): Promise<DepartmentPublic>;
  unitDelete(scope: CapabilityScope, input: OrgUnitDeleteInput): Promise<void>;
  unitMemberAdd(scope: CapabilityScope, input: OrgUnitMemberAddInput): Promise<DepartmentPublic>;
  unitMemberUpdate(
    scope: CapabilityScope,
    input: OrgUnitMemberUpdateInput,
  ): Promise<DepartmentPublic>;
  unitMemberRemove(scope: CapabilityScope, input: OrgUnitMemberRemoveInput): Promise<void>;
  unitChain(scope: CapabilityScope, input: OrgUnitChainInput): Promise<DepartmentChainResponse>;
  actorPrimaryUnitSet(
    scope: CapabilityScope,
    input: OrgActorPrimaryUnitInput,
  ): Promise<OrgActorPrimaryUnitResult>;
  memberList(scope: CapabilityScope): Promise<OrgMemberRow[]>;
  memberUpdate(scope: CapabilityScope, input: OrgMemberUpdateInput): Promise<OrgMemberUpdateResult>;
  memberRemove(scope: CapabilityScope, input: OrgMemberRemoveInput): Promise<void>;
  agentOwnerSet(scope: CapabilityScope, input: OrgAgentOwnerInput): Promise<OrgAgentOwnerResult>;
  boardUnitSet(scope: CapabilityScope, input: OrgBoardUnitInput): Promise<IssueBoardPublic>;
  escalationPolicyList(scope: CapabilityScope): Promise<EscalationPolicyPublic[]>;
  escalationPolicyCreate(
    scope: CapabilityScope,
    body: CreateEscalationPolicyBody,
  ): Promise<EscalationPolicyPublic>;
  escalationPolicyUpdate(
    scope: CapabilityScope,
    policyId: string,
    body: UpdateEscalationPolicyBody,
  ): Promise<EscalationPolicyPublic>;
  escalationPolicyDelete(
    scope: CapabilityScope,
    input: OrgEscalationPolicyDeleteInput,
  ): Promise<void>;
  escalationPolicyPreview(
    scope: CapabilityScope,
    policyId: string,
    issueId?: string,
  ): Promise<EscalationPolicyPreviewResponse>;
  escalationEvents(
    scope: CapabilityScope,
    query: ListEscalationEventsQuery,
  ): Promise<EscalationEventPublic[]>;
  teamBootstrap(scope: CapabilityScope, body: TeamBootstrapBody): Promise<TeamBootstrapResult>;
}
