import { Injectable } from '@harnesys/brix';
import type {
  WorkflowIssueAssignInput,
  WorkflowIssueAssignOutput,
  WorkflowIssueAttachInput,
  WorkflowIssueAttachOutput,
  WorkflowIssueCommentInput,
  WorkflowIssueCommentOutput,
  WorkflowIssueCreateInput,
  WorkflowIssueCreateManyInput,
  WorkflowIssueCreateManyOutput,
  WorkflowIssueCreateOutput,
  WorkflowIssueGetInput,
  WorkflowIssueGetOutput,
  WorkflowIssueMoveInput,
  WorkflowIssueMoveOutput,
  WorkflowIssueNotifyInput,
  WorkflowIssueNotifyOutput,
  WorkflowIssueOpContext,
  WorkflowIssueOperations,
  WorkflowIssueUpdateInput,
  WorkflowIssueUpdateOutput,
  WorkflowIssueWaitInput,
  WorkflowIssueWaitOutput,
} from '@harnesys/contracts';

@Injectable()
export abstract class WorkflowIssueOperationsPort implements WorkflowIssueOperations {
  abstract create(
    context: WorkflowIssueOpContext,
    input: WorkflowIssueCreateInput,
  ): Promise<WorkflowIssueCreateOutput>;
  abstract createMany(
    context: WorkflowIssueOpContext,
    input: WorkflowIssueCreateManyInput,
  ): Promise<WorkflowIssueCreateManyOutput>;
  abstract get(
    context: WorkflowIssueOpContext,
    input: WorkflowIssueGetInput,
  ): Promise<WorkflowIssueGetOutput>;
  abstract update(
    context: WorkflowIssueOpContext,
    input: WorkflowIssueUpdateInput,
  ): Promise<WorkflowIssueUpdateOutput>;
  abstract move(
    context: WorkflowIssueOpContext,
    input: WorkflowIssueMoveInput,
  ): Promise<WorkflowIssueMoveOutput>;
  abstract comment(
    context: WorkflowIssueOpContext,
    input: WorkflowIssueCommentInput,
  ): Promise<WorkflowIssueCommentOutput>;
  abstract attach(
    context: WorkflowIssueOpContext,
    input: WorkflowIssueAttachInput,
  ): Promise<WorkflowIssueAttachOutput>;
  abstract assign(
    context: WorkflowIssueOpContext,
    input: WorkflowIssueAssignInput,
  ): Promise<WorkflowIssueAssignOutput>;
  abstract wait(
    context: WorkflowIssueOpContext,
    input: WorkflowIssueWaitInput,
  ): Promise<WorkflowIssueWaitOutput>;
  abstract notify(
    context: WorkflowIssueOpContext,
    input: WorkflowIssueNotifyInput,
  ): Promise<WorkflowIssueNotifyOutput>;
}
