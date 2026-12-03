import { Module } from '@harnesys/brix';
import { ActorUseCaseModule } from '../../../application/actors/actor.use-case.module.ts';
import { DepartmentUseCaseModule } from '../../../application/departments/department.use-case.module.ts';
import { EscalationUseCaseModule } from '../../../application/escalation/escalation.use-case.module.ts';
import { IdentityUseCaseModule } from '../../../application/identity/identity.use-case.module.ts';
import { IssueUseCaseModule } from '../../../application/issues/issue.use-case.module.ts';
import { OrgAdminUseCases } from './org-admin.use-cases.ts';
import { OrgAdminToolsProvider } from './org-admin-tools.provider.ts';

@Module({
  imports: [
    ActorUseCaseModule,
    DepartmentUseCaseModule,
    EscalationUseCaseModule,
    IdentityUseCaseModule,
    IssueUseCaseModule,
  ],
  providers: [OrgAdminUseCases, OrgAdminToolsProvider],
  exports: [OrgAdminToolsProvider],
})
export class OrgAdminToolsModule {}
