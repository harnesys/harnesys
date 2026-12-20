import { Module } from '@harnesys/brix';
import { IssueBoardRepositoryPort } from '../../domain/issue/board-repository.port.ts';
import { IssueAssignmentPort } from '../../domain/issue/issue-assignment.port.ts';
import { IssueAttachmentRepositoryPort } from '../../domain/issue/issue-attachment-repository.port.ts';
import { IssueAttachmentStoragePort } from '../../domain/issue/issue-attachment-storage.port.ts';
import { IssueCommentRepositoryPort } from '../../domain/issue/issue-comment-repository.port.ts';
import { IssueDependencyRepositoryPort } from '../../domain/issue/issue-dependency-repository.port.ts';
import { IssueEventsPort } from '../../domain/issue/issue-events.port.ts';
import { IssueExecutionPort } from '../../domain/issue/issue-execution.port.ts';
import { IssueExecutionJournalPort } from '../../domain/issue/issue-execution-journal.port.ts';
import { IssueRepositoryPort } from '../../domain/issue/issue-repository.port.ts';
import { IssueScriptRunRepositoryPort } from '../../domain/issue/issue-script-run-repository.port.ts';
import { IssueWorkflowRunRepositoryPort } from '../../domain/issue/issue-workflow-run-repository.port.ts';
import {
  WorkflowBoardStartPort,
  WorkflowBoardTransferImportPort,
  WorkflowDefinitionLookupPort,
} from '../../domain/issue/workflow-board.port.ts';
import { IssueLabelRepositoryPort } from '../../domain/issue/label-repository.port.ts';
import { MachineHomeModule } from '../machine-home/machine-home.module.ts';
import { IssueExecutionAdapter } from '../org-sqlite/issue-execution.adapter.ts';
import { IssueExecutionJournalAdapter } from '../org-sqlite/issue-execution-journal.adapter.ts';
import { IssueBoardRepositoryAdapter } from './board-repository.adapter.ts';
import { IssueAssignmentAdapter } from './issue-assignment.adapter.ts';
import { IssueAttachmentRepositoryAdapter } from './issue-attachment-repository.adapter.ts';
import { IssueAttachmentStorageAdapter } from './issue-attachment-storage.adapter.ts';
import { IssueCommentRepositoryAdapter } from './issue-comment-repository.adapter.ts';
import { IssueDependencyRepositoryAdapter } from './issue-dependency-repository.adapter.ts';
import { IssueEventsAdapter } from './issue-events.adapter.ts';
import { IssueRepositoryAdapter } from './issue-repository.adapter.ts';
import { IssueScriptRunRepositoryAdapter } from './issue-script-run-repository.adapter.ts';
import { IssueWorkflowRunMemoryAdapter } from './issue-workflow-run-memory.adapter.ts';
import {
  UnconfiguredWorkflowBoardStartAdapter,
  UnconfiguredWorkflowBoardTransferImportAdapter,
  UnconfiguredWorkflowDefinitionLookupAdapter,
} from './workflow-board-ports.unconfigured.ts';
import { IssueLabelRepositoryAdapter } from './label-repository.adapter.ts';

@Module({
  global: true,
  imports: [MachineHomeModule],
  providers: [
    { provide: IssueRepositoryPort, useClass: IssueRepositoryAdapter },
    { provide: IssueBoardRepositoryPort, useClass: IssueBoardRepositoryAdapter },
    { provide: IssueLabelRepositoryPort, useClass: IssueLabelRepositoryAdapter },
    { provide: IssueCommentRepositoryPort, useClass: IssueCommentRepositoryAdapter },
    { provide: IssueDependencyRepositoryPort, useClass: IssueDependencyRepositoryAdapter },
    { provide: IssueAttachmentRepositoryPort, useClass: IssueAttachmentRepositoryAdapter },
    { provide: IssueAttachmentStoragePort, useClass: IssueAttachmentStorageAdapter },
    { provide: IssueAssignmentPort, useClass: IssueAssignmentAdapter },
    { provide: IssueEventsPort, useClass: IssueEventsAdapter },
    { provide: IssueExecutionPort, useClass: IssueExecutionAdapter },
    { provide: IssueExecutionJournalPort, useClass: IssueExecutionJournalAdapter },
    { provide: IssueScriptRunRepositoryPort, useClass: IssueScriptRunRepositoryAdapter },
    // G2: replace with the SQL adapter for `issue_workflow_runs` once the migration/table types land.
    { provide: IssueWorkflowRunRepositoryPort, useClass: IssueWorkflowRunMemoryAdapter },
    // INT: replace these fallbacks with SR-DEF/SR-RUN adapters after G4.
    { provide: WorkflowDefinitionLookupPort, useClass: UnconfiguredWorkflowDefinitionLookupAdapter },
    { provide: WorkflowBoardStartPort, useClass: UnconfiguredWorkflowBoardStartAdapter },
    { provide: WorkflowBoardTransferImportPort, useClass: UnconfiguredWorkflowBoardTransferImportAdapter },
  ],
  exports: [
    IssueRepositoryPort,
    IssueBoardRepositoryPort,
    IssueLabelRepositoryPort,
    IssueCommentRepositoryPort,
    IssueDependencyRepositoryPort,
    IssueAttachmentRepositoryPort,
    IssueAttachmentStoragePort,
    IssueAssignmentPort,
    IssueEventsPort,
    IssueExecutionPort,
    IssueExecutionJournalPort,
    IssueScriptRunRepositoryPort,
    IssueWorkflowRunRepositoryPort,
    WorkflowDefinitionLookupPort,
    WorkflowBoardStartPort,
    WorkflowBoardTransferImportPort,
  ],
})
export class IssueInfraModule {}
