import { Module } from '@harnesys/brix';
import { ApprovalAuthorityPort } from '../../domain/approval/approval-authority.port.ts';
import { ApprovalEventsPort } from '../../domain/approval/approval-events.port.ts';
import { ActorUseCaseModule } from '../actors/actor.use-case.module.ts';
import { ApprovalApplyRegistry } from './approval-apply.registry.ts';
import { ApprovalAuthorityService } from './approval-authority.service.ts';
import { ApprovalRequestService } from './approval-request.service.ts';
import { ApprovalTargetResolver } from './approval-target.resolver.ts';
import { CreatePermissionRuleUseCase } from './create-permission-rule.use-case.ts';
import { DecideApprovalUseCase } from './decide-approval.use-case.ts';
import { EligibleApprovalsReader } from './eligible-approvals.reader.ts';
import { GetApprovalUseCase } from './get-approval.use-case.ts';
import { ListApprovalsUseCase } from './list-approvals.use-case.ts';
import { ListPermissionRulesUseCase } from './list-permission-rules.use-case.ts';
import { RequestApprovalUseCase } from './request-approval.use-case.ts';
import { RevokePermissionRuleUseCase } from './revoke-permission-rule.use-case.ts';
import { SetApprovalArchiveUseCase } from './set-approval-archive.use-case.ts';

const useCases = [
  RequestApprovalUseCase,
  ListApprovalsUseCase,
  GetApprovalUseCase,
  DecideApprovalUseCase,
  ListPermissionRulesUseCase,
  CreatePermissionRuleUseCase,
  RevokePermissionRuleUseCase,
  SetApprovalArchiveUseCase,
];
const services = [ApprovalTargetResolver, ApprovalRequestService, EligibleApprovalsReader];

@Module({
  imports: [ActorUseCaseModule],
  providers: [
    ...services,
    ApprovalApplyRegistry,
    { provide: ApprovalAuthorityPort, useClass: ApprovalAuthorityService },
    ...useCases,
  ],
  exports: [
    ...services,
    ...useCases,
    ApprovalApplyRegistry,
    ApprovalAuthorityPort,
    ApprovalEventsPort,
  ],
})
export class ApprovalUseCaseModule {}
