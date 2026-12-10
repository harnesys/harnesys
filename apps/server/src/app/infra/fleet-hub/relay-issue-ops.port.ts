import type { IssueNudgeResponse, WorkerOrgOperation } from '@harnesys/contracts';
import {
  type IssueAttachmentRecord,
  type IssueCommentRecord,
  type IssueDependencyType,
  type IssueRecord,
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

  async redispatch(issueId: string, agentId?: string): Promise<IssueRecord> {
    return toIssueToolRow(
      (await this.post({
        kind: 'issue.redispatch',
        issueId,
        ...(agentId ? { agentId } : {}),
      })) as IssueRecord,
    );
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

  addSourceAttachment(
    issueId: string,
    input: IssueSourceAttachmentInput,
  ): Promise<IssueAttachmentRecord> {
    return this.post({
      kind: 'issue.addSourceAttachment',
      issueId,
      body: {
        sourceId: input.sourceId,
        sourcePath: input.sourcePath,
        ...(input.name ? { name: input.name } : {}),
      },
    }) as Promise<IssueAttachmentRecord>;
  }
}
