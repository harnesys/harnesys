import { Injectable } from '@harnesys/brix';
import { AddDepartmentMemberUseCase } from '../../../application/departments/add-department-member.use-case.ts';
import { CreateDepartmentUseCase } from '../../../application/departments/create-department.use-case.ts';
import { DeleteDepartmentUseCase } from '../../../application/departments/delete-department.use-case.ts';
import { GetDepartmentChainUseCase } from '../../../application/departments/get-department-chain.use-case.ts';
import { RemoveDepartmentMemberUseCase } from '../../../application/departments/remove-department-member.use-case.ts';
import { UpdateDepartmentUseCase } from '../../../application/departments/update-department.use-case.ts';
import { UpdateDepartmentMemberUseCase } from '../../../application/departments/update-department-member.use-case.ts';
import { CreateEscalationPolicyUseCase } from '../../../application/escalation/create-escalation-policy.use-case.ts';
import { DeleteEscalationPolicyUseCase } from '../../../application/escalation/delete-escalation-policy.use-case.ts';
import { ListEscalationEventsUseCase } from '../../../application/escalation/list-escalation-events.use-case.ts';
import { ListEscalationPoliciesUseCase } from '../../../application/escalation/list-escalation-policies.use-case.ts';
import { PreviewEscalationPolicyUseCase } from '../../../application/escalation/preview-escalation-policy.use-case.ts';
import { UpdateEscalationPolicyUseCase } from '../../../application/escalation/update-escalation-policy.use-case.ts';
import { ListMembersUseCase } from '../../../application/identity/list-members.use-case.ts';
import { RemoveMembershipUseCase } from '../../../application/identity/remove-membership.use-case.ts';
import { UpdateMembershipUseCase } from '../../../application/identity/update-membership.use-case.ts';
import { UpdateIssueBoardUseCase } from '../../../application/issues/update-issue-board.use-case.ts';
import { BootstrapOrgTeamUseCase } from '../../../application/teams/bootstrap-org-team.use-case.ts';

@Injectable()
export class OrgAdminUseCases {
  constructor(
    private readonly createDepartment: CreateDepartmentUseCase,
    private readonly updateDepartment: UpdateDepartmentUseCase,
    private readonly deleteDepartment: DeleteDepartmentUseCase,
    private readonly addDepartmentMember: AddDepartmentMemberUseCase,
    private readonly updateDepartmentMember: UpdateDepartmentMemberUseCase,
    private readonly removeDepartmentMember: RemoveDepartmentMemberUseCase,
    private readonly getDepartmentChain: GetDepartmentChainUseCase,
    private readonly listMembers: ListMembersUseCase,
    private readonly updateMembership: UpdateMembershipUseCase,
    private readonly removeMembership: RemoveMembershipUseCase,
    private readonly updateIssueBoard: UpdateIssueBoardUseCase,
    private readonly createEscalationPolicy: CreateEscalationPolicyUseCase,
    private readonly updateEscalationPolicy: UpdateEscalationPolicyUseCase,
    private readonly deleteEscalationPolicy: DeleteEscalationPolicyUseCase,
    private readonly listEscalationPolicies: ListEscalationPoliciesUseCase,
    private readonly previewEscalationPolicy: PreviewEscalationPolicyUseCase,
    private readonly listEscalationEvents: ListEscalationEventsUseCase,
    private readonly bootstrapOrgTeam: BootstrapOrgTeamUseCase,
  ) {}

  get departments() {
    return {
      create: this.createDepartment,
      update: this.updateDepartment,
      delete: this.deleteDepartment,
      addMember: this.addDepartmentMember,
      updateMember: this.updateDepartmentMember,
      removeMember: this.removeDepartmentMember,
      chain: this.getDepartmentChain,
    };
  }

  get people() {
    return {
      list: this.listMembers,
      update: this.updateMembership,
      remove: this.removeMembership,
    };
  }

  get boards() {
    return { update: this.updateIssueBoard };
  }

  get escalations() {
    return {
      create: this.createEscalationPolicy,
      update: this.updateEscalationPolicy,
      delete: this.deleteEscalationPolicy,
      list: this.listEscalationPolicies,
      preview: this.previewEscalationPolicy,
      events: this.listEscalationEvents,
    };
  }

  get teams() {
    return { bootstrap: this.bootstrapOrgTeam };
  }
}
