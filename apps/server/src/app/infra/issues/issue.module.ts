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
import { ActorModule } from '../actor/actor.module.ts';
import { MachineHomeModule } from '../machine-home/machine-home.module.ts';
import { WorkflowDefinitionsInfraModule } from '../workflows/definitions/workflow-definitions.module.ts';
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
import { IssueWorkflowRunRepositoryAdapter } from './issue-workflow-run-repository.adapter.ts';
import { UnconfiguredWorkflowBoardStartAdapter } from './workflow-board-ports.unconfigured.ts';
import { WorkflowBoardTransferImportAdapter } from './workflow-board-transfer-import.adapter.ts';
import { WorkflowDefinitionLookupAdapter } from './workflow-definition-lookup.adapter.ts';
import { IssueLabelRepositoryAdapter } from './label-repository.adapter.ts';

@Module({
  global: true,
  imports: [ActorModule, MachineHomeModule, WorkflowDefinitionsInfraModule],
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
    { provide: IssueWorkflowRunRepositoryPort, useClass: IssueWorkflowRunRepositoryAdapter },
    { provide: WorkflowDefinitionLookupPort, useClass: WorkflowDefinitionLookupAdapter },
    // SR-RUN has not landed yet: replaced by the SR-RUN start adapter in the SR-RUN integration step.
    { provide: WorkflowBoardStartPort, useClass: UnconfiguredWorkflowBoardStartAdapter },
    { provide: WorkflowBoardTransferImportPort, useClass: WorkflowBoardTransferImportAdapter },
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
