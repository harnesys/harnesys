import { Module } from '@harnesys/brix';
import { IssueThreadRunGatePort } from '../../domain/issue/issue-thread-run-gate.port.ts';
import { ActorUseCaseModule } from '../actors/actor.use-case.module.ts';
import { ApprovalUseCaseModule } from '../approvals/approval.use-case.module.ts';
import { FleetUseCaseModule } from '../fleet/fleet.use-case.module.ts';
import { NotificationsUseCaseModule } from '../notifications/notifications-use-case.module.ts';
import { SkillsUseCaseModule } from '../skills/skills.use-case.module.ts';
import { SourceUseCaseModule } from '../source/source.use-case.module.ts';
import { AddThreadAgentUseCase } from './add-thread-agent.use-case.ts';
import { AddThreadMemberUseCase } from './add-thread-member.use-case.ts';
import { AddThreadParticipantUseCase } from './add-thread-participant.use-case.ts';
import { CancelRunUseCase } from './cancel-run.use-case.ts';
import { CompactThreadUseCase } from './compact-thread.use-case.ts';
import { CreateDirectThreadUseCase } from './create-direct-thread.use-case.ts';
import { CreateThreadUseCase } from './create-thread.use-case.ts';
import { DeleteThreadUseCase } from './delete-thread.use-case.ts';
import { DeleteThreadEventUseCase } from './delete-thread-event.use-case.ts';
import { DeleteThreadMessageRatingUseCase } from './delete-thread-message-rating.use-case.ts';
import { DeleteThreadPlanUseCase } from './delete-thread-plan.use-case.ts';
import { ExportThreadUseCase } from './export-thread.use-case.ts';
import { GetRunSubtreeUseCase } from './get-run-subtree.use-case.ts';
import { GetThreadAttachmentUseCase } from './get-thread-attachment.use-case.ts';
import { GetThreadEventUseCase } from './get-thread-event.use-case.ts';
import { GetThreadHistoryUseCase } from './get-thread-history.use-case.ts';
import { GetThreadPlanUseCase } from './get-thread-plan.use-case.ts';
import { GetThreadRawModelRequestUseCase } from './get-thread-raw-model-request.use-case.ts';
import { GetThreadSummaryUseCase } from './get-thread-summary.use-case.ts';
import { GetThreadWorkspacePathUseCase } from './get-thread-workspace-path.use-case.ts';
import { IssueThreadRunGateService } from './issue-thread-run-gate.service.ts';
import { IssueWorkspaceService } from './issue-workspace.service.ts';
import { LeaveThreadUseCase } from './leave-thread.use-case.ts';
import { ListRunArtifactsUseCase } from './list-run-artifacts.use-case.ts';
import { ListThreadAttachmentsUseCase } from './list-thread-attachments.use-case.ts';
import { ListThreadFilesUseCase } from './list-thread-files.use-case.ts';
import { ListThreadMessageRatingsUseCase } from './list-thread-message-ratings.use-case.ts';
import { ListThreadRawModelRequestsUseCase } from './list-thread-raw-model-requests.use-case.ts';
import { ListThreadRunsUseCase } from './list-thread-runs.use-case.ts';
import { ListThreadsUseCase } from './list-threads.use-case.ts';
import { MarkThreadReadUseCase } from './mark-thread-read.use-case.ts';
import { ReadThreadFileUseCase } from './read-thread-file.use-case.ts';
import { RemoveThreadAgentUseCase } from './remove-thread-agent.use-case.ts';
import { RemoveThreadMemberUseCase } from './remove-thread-member.use-case.ts';
import { RemoveThreadParticipantUseCase } from './remove-thread-participant.use-case.ts';
import { RespondRunUseCase } from './respond-run.use-case.ts';
import { RetryRunUseCase } from './retry-run.use-case.ts';
import { RunCancellationService } from './run-cancellation.service.ts';
import { SearchThreadMessagesUseCase } from './search-thread-messages.use-case.ts';
import { SendThreadMessageUseCase } from './send-thread-message.use-case.ts';
import { SendThreadRunUseCase } from './send-thread-run.use-case.ts';
import { SetThreadArchiveUseCase } from './set-thread-archive.use-case.ts';
import { SetThreadMessageRatingUseCase } from './set-thread-message-rating.use-case.ts';
import { StopDelegatedThreadUseCase } from './stop-delegated-thread.use-case.ts';
import { StreamRunEventsUseCase } from './stream-run-events.use-case.ts';
import { SyncThreadEventsUseCase } from './sync-thread-events.use-case.ts';
import { ThreadAccessService } from './thread-access.service.ts';
import { ThreadAuthoringExecutor } from './thread-authoring.executor.ts';
import { ThreadAutomationService } from './thread-automation.service.ts';
import { ThreadBroadcastNotifier } from './thread-broadcast.notifier.ts';
import { ThreadCreationService } from './thread-creation.service.ts';
import { ThreadDeleteImpactUseCase } from './thread-delete-impact.use-case.ts';
import { ThreadDepartureService } from './thread-departure.service.ts';
import { ThreadMentionNotifier } from './thread-mention.notifier.ts';
import { ThreadMessageQueueUseCase } from './thread-message-queue.use-case.ts';
import { ThreadSummaryAssembler } from './thread-summary.assembler.ts';
import { ThreadWorkspaceService } from './thread-workspace.service.ts';
import { TickWaitTimersUseCase } from './tick-wait-timers.use-case.ts';
import { UndoThreadCompactUseCase } from './undo-thread-compact.use-case.ts';
import { UpdateThreadBindingUseCase } from './update-thread-binding.use-case.ts';
import { UpdateThreadIssueUseCase } from './update-thread-issue.use-case.ts';
import { UpdateThreadMemberUseCase } from './update-thread-member.use-case.ts';
import { UpdateThreadMetaUseCase } from './update-thread-meta.use-case.ts';
import { UpdateThreadPolicyUseCase } from './update-thread-policy.use-case.ts';
import { UpdateThreadReadStateUseCase } from './update-thread-read-state.use-case.ts';
import { UpdateThreadVisibilityUseCase } from './update-thread-visibility.use-case.ts';
import { UploadThreadAttachmentUseCase } from './upload-thread-attachment.use-case.ts';
import { WriteThreadFileUseCase } from './write-thread-file.use-case.ts';

const useCases = [
  CreateThreadUseCase,
  CreateDirectThreadUseCase,
  ListThreadsUseCase,
  GetThreadHistoryUseCase,
  SearchThreadMessagesUseCase,
  GetThreadSummaryUseCase,
  GetThreadWorkspacePathUseCase,
  GetRunSubtreeUseCase,
  ListRunArtifactsUseCase,
  SyncThreadEventsUseCase,
  GetThreadEventUseCase,
  SendThreadMessageUseCase,
  SendThreadRunUseCase,
  CancelRunUseCase,
  StopDelegatedThreadUseCase,
  CompactThreadUseCase,
  UndoThreadCompactUseCase,
  MarkThreadReadUseCase,
  GetThreadPlanUseCase,
  DeleteThreadPlanUseCase,
  ExportThreadUseCase,
  RespondRunUseCase,
  RetryRunUseCase,
  StreamRunEventsUseCase,
  DeleteThreadUseCase,
  DeleteThreadEventUseCase,
  DeleteThreadMessageRatingUseCase,
  ListThreadMessageRatingsUseCase,
  SetThreadMessageRatingUseCase,
  ThreadDeleteImpactUseCase,
  UpdateThreadBindingUseCase,
  UpdateThreadIssueUseCase,
  UpdateThreadMetaUseCase,
  UpdateThreadPolicyUseCase,
  SetThreadArchiveUseCase,
  AddThreadAgentUseCase,
  RemoveThreadAgentUseCase,
  AddThreadMemberUseCase,
  UpdateThreadMemberUseCase,
  RemoveThreadMemberUseCase,
  LeaveThreadUseCase,
  UpdateThreadVisibilityUseCase,
  UpdateThreadReadStateUseCase,
  AddThreadParticipantUseCase,
  RemoveThreadParticipantUseCase,
  TickWaitTimersUseCase,
  UploadThreadAttachmentUseCase,
  ListThreadAttachmentsUseCase,
  ListThreadFilesUseCase,
  ReadThreadFileUseCase,
  WriteThreadFileUseCase,
  ListThreadRawModelRequestsUseCase,
  ListThreadRunsUseCase,
  GetThreadRawModelRequestUseCase,
  GetThreadAttachmentUseCase,
  ThreadMessageQueueUseCase,
];

@Module({
  imports: [
    ActorUseCaseModule,
    FleetUseCaseModule,
    SkillsUseCaseModule,
    ApprovalUseCaseModule,
    NotificationsUseCaseModule,
    SourceUseCaseModule,
  ],
  providers: [
    ...useCases,
    ThreadCreationService,
    ThreadSummaryAssembler,
    IssueWorkspaceService,
    ThreadWorkspaceService,
    ThreadAccessService,
    ThreadBroadcastNotifier,
    ThreadMentionNotifier,
    ThreadDepartureService,
    ThreadAuthoringExecutor,
    ThreadAutomationService,
    RunCancellationService,
    { provide: IssueThreadRunGatePort, useClass: IssueThreadRunGateService },
  ],
  exports: [
    ...useCases,
    ThreadCreationService,
    ThreadSummaryAssembler,
    ThreadWorkspaceService,
    ThreadBroadcastNotifier,
    ThreadMentionNotifier,
    ThreadDepartureService,
    ThreadAuthoringExecutor,
    ThreadAutomationService,
    RunCancellationService,
    IssueThreadRunGatePort,
  ],
})
export class ThreadUseCaseModule {}
