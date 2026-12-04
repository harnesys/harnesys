import type { CapabilityScope, IssueCommentRecord } from 'harnesys';
import type { AddIssueCommentUseCase } from '../../../application/issues/add-issue-comment.use-case.ts';

export async function addIssueCommentAsAgent(
  addComment: Pick<AddIssueCommentUseCase, 'execute'>,
  scope: CapabilityScope,
  issueId: string,
  body: string,
): Promise<IssueCommentRecord> {
  const res = await addComment.execute({
    orgId: scope.orgId,
    issueId,
    authorType: 'agent',
    authorAgentId: scope.agentId,
    body: { body },
  });
  const last = res.items.at(-1);
  if (!last) {
    throw new Error('comment was not persisted');
  }
  return last;
}
