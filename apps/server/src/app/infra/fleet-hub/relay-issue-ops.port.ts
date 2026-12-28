import type { IssueNudgeResponse, WorkerOrgOperation } from '@harnesys/contracts';
import {
  codedRunError,
  type IssueAttachmentRecord,
  type IssueCommentRecord,
  type IssueDependencyType,
  type IssueRecord,
  type IssueRedispatchResult,
  type IssueSourceAttachmentInput,
  toIssueToolRow,
} from 'harnesys';

type PostOperation = (operation: WorkerOrgOperation) => Promise<unknown>;

export class RelayIssueOpsPort {
  constructor(private readonly post: PostOperation) {}

  async archive(issueId: string, archived: boolean): Promise<IssueRecord> {
    return toIssueToolRow(
      (await this.post({ kind: 'issue.archive', issueId, archived })) as IssueRecord,
    );
  }

  nudge(issueId: string): Promise<IssueNudgeResponse> {
    return this.post({ kind: 'issue.nudge', issueId }) as Promise<IssueNudgeResponse>;
  }

  async redispatch(issueId: string, agentId?: string): Promise<IssueRedispatchResult> {
    const res = (await this.post({
      kind: 'issue.redispatch',
      issueId,
      ...(agentId ? { agentId } : {}),
    })) as IssueRedispatchResult;
    return { ...res, issue: toIssueToolRow(res.issue as IssueRecord) };
  }

  async comment(issueId: string, body: string): Promise<IssueCommentRecord> {
    const res = (await this.post({
      kind: 'issue.comment',
      issueId,
      body: { body },
    })) as { items: IssueCommentRecord[] };
    const last = res.items.at(-1);
    if (!last) {
      throw new Error('comment was not persisted');
    }
    return last;
  }

  async addDependency(
    issueId: string,
    dependsOnIssueId: string,
    type?: IssueDependencyType,
  ): Promise<void> {
    await this.post({
      kind: 'issue.addDependency',
      issueId,
      body: { dependsOnIssueId, ...(type ? { type } : {}) },
    });
  }

  async removeDependency(issueId: string, dependsOnIssueId: string): Promise<void> {
    await this.post({ kind: 'issue.removeDependency', issueId, dependsOnIssueId });
  }

  async addSourceAttachment(
    issueId: string,
    input: IssueSourceAttachmentInput,
  ): Promise<IssueAttachmentRecord> {
    if (input.sourceRoot === undefined) {
      throw codedRunError(
        'SOURCE_PATH_UNAVAILABLE',
        'snapshot attachments must include a source root; pass sourceRoot with the absolute source path (SOURCE_PATH_UNAVAILABLE)',
      );
    }
    return this.post({
      kind: 'issue.addSourceAttachment',
      issueId,
      body: {
        sourceRoot: input.sourceRoot,
        filePath: input.filePath,
        ...(input.name ? { name: input.name } : {}),
      },
    }) as Promise<IssueAttachmentRecord>;
  }
}
