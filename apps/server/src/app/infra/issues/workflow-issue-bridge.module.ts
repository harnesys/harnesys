import { Module } from '@harnesys/brix';
import { IssueUseCaseModule } from '../../application/issues/issue.use-case.module.ts';
import { IssueAssignmentUseCaseModule } from '../../application/issues/issue-assignment.use-case.module.ts';
import { NotificationsUseCaseModule } from '../../application/notifications/notifications-use-case.module.ts';
import { WorkflowIssueActorsPort } from '../../domain/workflow/run/workflow-issue-actors.port.ts';
import { WorkflowRunSettlementHookPort } from '../../domain/workflow/run/workflow-run-settlement-hook.port.ts';
import { WORKFLOW_ISSUE_OPERATIONS } from '../../domain/workflow/run/workflow-runtime.tokens.ts';
import { IssueInfraModule } from './issue.module.ts';
import { WorkflowIssueActorsAdapter } from './workflow-issue-actors.adapter.ts';
import {
  WorkflowIssueOperationsAdapter,
  WorkflowIssueOperationsPort,
} from './workflow-issue-operations.adapter.ts';
import { WorkflowRunSettlementHookAdapter } from './workflow-run-settlement-hook.adapter.ts';

/**
 * IS side of the SR-RUN bridge: binds SR-RUN runtime tokens to the IS adapters.
 * Import this module from WorkflowRuntimeModule (INT) after removing the placeholder
 * providers for WORKFLOW_ISSUE_OPERATIONS / WorkflowIssueActorsPort /
 * WorkflowRunSettlementHookPort from that module.
 */
@Module({
  imports: [
    IssueInfraModule,
    IssueUseCaseModule,
    IssueAssignmentUseCaseModule,
    NotificationsUseCaseModule,
  ],
  providers: [
    { provide: WorkflowIssueOperationsPort, useClass: WorkflowIssueOperationsAdapter },
    { provide: WorkflowIssueActorsPort, useClass: WorkflowIssueActorsAdapter },
    { provide: WorkflowRunSettlementHookPort, useClass: WorkflowRunSettlementHookAdapter },
    {
      provide: WORKFLOW_ISSUE_OPERATIONS,
      useFactory: (operations: WorkflowIssueOperationsPort) => operations,
      inject: [WorkflowIssueOperationsPort],
    },
  ],
  exports: [WORKFLOW_ISSUE_OPERATIONS, WorkflowIssueActorsPort, WorkflowRunSettlementHookPort],
})
export class WorkflowIssueBridgeModule {}
