import { Module } from '@harnesys/brix';
import { EscalationUseCaseModule } from '../../application/escalation/escalation.use-case.module.ts';
import {
  EscalationEventRepositoryPort,
  EscalationPolicyRepositoryPort,
  EscalationSubjectsPort,
} from '../../domain/escalation/escalation.port.ts';
import { EscalationEventsPort } from '../../domain/escalation/escalation-events.port.ts';
import { MachineHomeModule } from '../machine-home/machine-home.module.ts';
import { EscalationEventStore } from '../org-sqlite/escalation-event.store.ts';
import { EscalationPolicyStore } from '../org-sqlite/escalation-policy.store.ts';
import { ApprovalPendingSubjectProvider } from './approval-pending-subject.provider.ts';
import { EscalationEventsAdapter } from './escalation-events.adapter.ts';
import { EscalationSubjectRegistryAdapter } from './escalation-subject-registry.adapter.ts';
import { EscalationWorkerAdapter } from './escalation-worker.adapter.ts';
import { IssueOverdueSubjectProvider } from './issue-overdue-subject.provider.ts';
import { IssueStalledSubjectProvider } from './issue-stalled-subject.provider.ts';
import { IssueStatusAgedSubjectProvider } from './issue-status-aged-subject.provider.ts';
import { IssueUnassignedSubjectProvider } from './issue-unassigned-subject.provider.ts';

@Module({
  global: true,
  imports: [EscalationUseCaseModule, MachineHomeModule],
  providers: [
    { provide: EscalationEventsPort, useClass: EscalationEventsAdapter },
    { provide: EscalationPolicyRepositoryPort, useClass: EscalationPolicyStore },
    { provide: EscalationEventRepositoryPort, useClass: EscalationEventStore },
    IssueUnassignedSubjectProvider,
    IssueStalledSubjectProvider,
    IssueOverdueSubjectProvider,
    ApprovalPendingSubjectProvider,
    IssueStatusAgedSubjectProvider,
    {
      provide: EscalationSubjectsPort,
      useFactory: (
        unassigned: IssueUnassignedSubjectProvider,
        stalled: IssueStalledSubjectProvider,
        overdue: IssueOverdueSubjectProvider,
        approval: ApprovalPendingSubjectProvider,
        statusAged: IssueStatusAgedSubjectProvider,
      ) =>
        new EscalationSubjectRegistryAdapter([unassigned, stalled, overdue, approval, statusAged]),
      inject: [
        IssueUnassignedSubjectProvider,
        IssueStalledSubjectProvider,
        IssueOverdueSubjectProvider,
        ApprovalPendingSubjectProvider,
        IssueStatusAgedSubjectProvider,
      ],
    },
    EscalationWorkerAdapter,
  ],
  exports: [
    EscalationEventsPort,
    EscalationPolicyRepositoryPort,
    EscalationEventRepositoryPort,
    EscalationSubjectsPort,
  ],
})
export class EscalationInfraModule {}
