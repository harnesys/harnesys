import { Module } from '@harnesys/brix';
import { IssueFirePort } from '../../domain/issue/issue-fire.port.ts';
import { ActorUseCaseModule } from '../actors/actor.use-case.module.ts';
import { NotificationsUseCaseModule } from '../notifications/notifications-use-case.module.ts';
import { SourceUseCaseModule } from '../source/source.use-case.module.ts';
import { ThreadUseCaseModule } from '../threads/thread.use-case.module.ts';
import { AddBoardStatusUseCase } from './add-board-status.use-case.ts';
import { AddIssueCommentUseCase } from './add-issue-comment.use-case.ts';
import { AddIssueDependencyUseCase } from './add-issue-dependency.use-case.ts';
import { AddIssueSourceAttachmentUseCase } from './add-issue-source-attachment.use-case.ts';
import { AssignIssueUseCase } from './assign-issue.use-case.ts';
import { BoardScriptRecoveryService } from './board-script-recovery.service.ts';
import { BoardScriptRunService } from './board-script-run.service.ts';
import { BoardScriptSettleBus } from './board-script-settle-bus.ts';
import { BoardScriptSettledCoordinator } from './board-script-settled.coordinator.ts';
import { BoardWorkflowRecoveryService } from './board-workflow-recovery.service.ts';
import { BoardWorkflowRunService } from './board-workflow-run.service.ts';
import { BoardWorkflowRunSettlementHandler } from './board-workflow-run-settlement-handler.ts';
import { BoardWorkflowSettleBus } from './board-workflow-settle-bus.ts';
import { BoardWorkflowSettledCoordinator } from './board-workflow-settled.coordinator.ts';
import { StartIssueWorkflowRunUseCase } from './start-issue-workflow-run.use-case.ts';
import { CreateIssueUseCase } from './create-issue.use-case.ts';
import { CreateIssueBoardUseCase } from './create-issue-board.use-case.ts';
import { CreateIssueLabelUseCase } from './create-issue-label.use-case.ts';
import { CreateIssueWorktreeUseCase } from './create-issue-worktree.use-case.ts';
import { DeleteIssueUseCase } from './delete-issue.use-case.ts';
import { DeleteIssueAttachmentUseCase } from './delete-issue-attachment.use-case.ts';
import { DeleteIssueBoardUseCase } from './delete-issue-board.use-case.ts';
import { DeleteIssueLabelUseCase } from './delete-issue-label.use-case.ts';
import { IssueAssignmentDispatchService } from './dispatch-assigned-agent.ts';
import { ExportIssueBoardUseCase } from './export-issue-board.use-case.ts';
import { FireIssueUseCase } from './fire-issue.use-case.ts';
import { GetIssueUseCase } from './get-issue.use-case.ts';
import { GetIssueAttachmentUseCase } from './get-issue-attachment.use-case.ts';
import { GetIssueBoardUseCase } from './get-issue-board.use-case.ts';
import { ImportIssueBoardUseCase } from './import-issue-board.use-case.ts';
import { IssueAssignmentUseCaseModule } from './issue-assignment.use-case.module.ts';
import { IssueExecutionSettledCoordinator } from './issue-execution-settled.coordinator.ts';
import { IssueFireBinding } from './issue-fire.binding.ts';
import { IssueRouteUseCase } from './issue-route.use-case.ts';
import { IssueRunNoticeUseCase } from './issue-run-notice.use-case.ts';
import { IssueRunStartWatcher } from './issue-run-start.watcher.ts';
import { ListIssueAssignmentsUseCase } from './list-issue-assignments.use-case.ts';
import { ListIssueBoardsUseCase } from './list-issue-boards.use-case.ts';
import { ListIssueCommentsUseCase } from './list-issue-comments.use-case.ts';
import { ListIssueLabelsUseCase } from './list-issue-labels.use-case.ts';
import { ListIssuesUseCase } from './list-issues.use-case.ts';
import { NudgeIssueUseCase } from './nudge-issue.use-case.ts';
import { PreviewBoardRulesUseCase } from './preview-board-rules.use-case.ts';
import { ReconcileIssueUseCase } from './reconcile-issue.use-case.ts';
import { RecordIssueVerdictUseCase } from './record-issue-verdict.use-case.ts';
import { RedispatchIssueUseCase } from './redispatch-issue.use-case.ts';
import { RemoveBoardRuleUseCase } from './remove-board-rule.use-case.ts';
import { RemoveBoardStatusUseCase } from './remove-board-status.use-case.ts';
import { RemoveIssueDependencyUseCase } from './remove-issue-dependency.use-case.ts';
import { ReorderBoardRulesUseCase } from './reorder-board-rules.use-case.ts';
import { ReorderBoardStatusesUseCase } from './reorder-board-statuses.use-case.ts';
import { RunSettledRulesUseCase } from './run-settled-rules.use-case.ts';
import { SaveBoardRuleUseCase } from './save-board-rule.use-case.ts';
import { SetIssueArchiveUseCase } from './set-issue-archive.use-case.ts';
import { SetIssueBoardArchiveUseCase } from './set-issue-board-archive.use-case.ts';
import { UnassignIssueUseCase } from './unassign-issue.use-case.ts';
import { UpdateBoardStatusUseCase } from './update-board-status.use-case.ts';
import { UpdateIssueUseCase } from './update-issue.use-case.ts';
import { UpdateIssueBoardUseCase } from './update-issue-board.use-case.ts';
import { UpdateIssueLabelUseCase } from './update-issue-label.use-case.ts';
import { UpdateIssueStatusUseCase } from './update-issue-status.use-case.ts';
import { UploadIssueAttachmentUseCase } from './upload-issue-attachment.use-case.ts';
import { WorkflowIssueOperationsAdapter, WorkflowIssueOperationsPort } from '../../infra/issues/workflow-issue-operations.adapter.ts';

const useCases = [
  CreateIssueBoardUseCase,
  ListIssueBoardsUseCase,
  GetIssueBoardUseCase,
  UpdateIssueBoardUseCase,
  AddBoardStatusUseCase,
  UpdateBoardStatusUseCase,
  RemoveBoardStatusUseCase,
  ReorderBoardStatusesUseCase,
  SaveBoardRuleUseCase,
  RemoveBoardRuleUseCase,
  ReorderBoardRulesUseCase,
  PreviewBoardRulesUseCase,
  SetIssueBoardArchiveUseCase,
  DeleteIssueBoardUseCase,
  ExportIssueBoardUseCase,
  ImportIssueBoardUseCase,
  CreateIssueUseCase,
  ListIssuesUseCase,
  GetIssueUseCase,
  IssueRouteUseCase,
  UpdateIssueUseCase,
  UpdateIssueStatusUseCase,
  SetIssueArchiveUseCase,
  DeleteIssueUseCase,
  AddIssueCommentUseCase,
  ListIssueCommentsUseCase,
  AddIssueDependencyUseCase,
  RemoveIssueDependencyUseCase,
  UploadIssueAttachmentUseCase,
  AddIssueSourceAttachmentUseCase,
  GetIssueAttachmentUseCase,
  DeleteIssueAttachmentUseCase,
  CreateIssueLabelUseCase,
  ListIssueLabelsUseCase,
  UpdateIssueLabelUseCase,
  DeleteIssueLabelUseCase,
  NudgeIssueUseCase,
  CreateIssueWorktreeUseCase,
  RunSettledRulesUseCase,
  IssueRunNoticeUseCase,
  IssueExecutionSettledCoordinator,
  ReconcileIssueUseCase,
  RecordIssueVerdictUseCase,
  RedispatchIssueUseCase,
  AssignIssueUseCase,
  UnassignIssueUseCase,
  ListIssueAssignmentsUseCase,
  StartIssueWorkflowRunUseCase,
];

@Module({
  imports: [
    ActorUseCaseModule,
    IssueAssignmentUseCaseModule,
    NotificationsUseCaseModule,
    SourceUseCaseModule,
    ThreadUseCaseModule,
  ],
  providers: [
    FireIssueUseCase,
    IssueAssignmentDispatchService,
    IssueRunStartWatcher,
    BoardScriptSettleBus,
    BoardScriptRunService,
    BoardScriptSettledCoordinator,
    BoardScriptRecoveryService,
    BoardWorkflowSettleBus,
    BoardWorkflowRunService,
    BoardWorkflowRunSettlementHandler,
    BoardWorkflowSettledCoordinator,
    BoardWorkflowRecoveryService,
    { provide: WorkflowIssueOperationsPort, useClass: WorkflowIssueOperationsAdapter },
    { provide: IssueFirePort, useClass: IssueFireBinding },
    ...useCases,
  ],
  exports: [
    IssueFirePort,
    IssueAssignmentDispatchService,
    BoardScriptRunService,
    BoardWorkflowRunService,
    BoardWorkflowRunSettlementHandler,
    WorkflowIssueOperationsPort,
    ...useCases,
  ],
})
export class IssueUseCaseModule {}
