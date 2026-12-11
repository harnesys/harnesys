import type { IssueAttachmentPublic, IssuePublic, RuleTrace } from '@harnesys/contracts';
import type {
  IssueAttachmentRecord,
  IssueFireSuppression,
  IssueRecord,
  IssueToolRow,
  IssueTransitionResult,
} from 'harnesys';
import { toIssueToolRow } from 'harnesys';

export interface IssueSourceLabel {
  name: string;
  path: string | null;
}

export type IssueSourceLabels = ReadonlyMap<string, IssueSourceLabel>;

function sourceLabelOf(
  sourceId: string | null,
  sources: IssueSourceLabels,
): IssueSourceLabel | undefined {
  return sourceId === null ? undefined : sources.get(sourceId);
}

export function toToolIssue(issue: IssuePublic, sources: IssueSourceLabels): IssueToolRow {
  const { sourceId, worktree, ...rest } = issue;
  const source = sourceLabelOf(sourceId, sources);
  const record: IssueRecord = {
    ...rest,
    assigneeAgentId:
      issue.assignee?.kind === 'agent' && issue.dispatch.kind === 'agent'
        ? issue.dispatch.agentId
        : null,
    sourceName: source?.name ?? null,
    sourcePath: source?.path ?? null,
    worktree: worktree === null ? null : { branch: worktree.branch, path: worktree.path },
  };
  return toIssueToolRow(record);
}

export function toToolTransition(
  result: IssuePublic & {
    fireSuppressed?: IssueFireSuppression;
    ruleTrace?: RuleTrace;
  },
  sources: IssueSourceLabels,
): IssueTransitionResult {
  return toToolIssue(result, sources);
}

export function toToolAttachment(
  attachment: IssueAttachmentPublic,
  sources: IssueSourceLabels,
): IssueAttachmentRecord {
  const source = sourceLabelOf(attachment.sourceId, sources);
  return {
    id: attachment.id,
    issueId: attachment.issueId,
    kind: attachment.kind,
    name: attachment.name,
    mediaType: attachment.mediaType,
    kindMedia: attachment.kindMedia,
    sizeBytes: attachment.sizeBytes,
    sourceRoot: source?.path ?? null,
    sourcePath: attachment.sourcePath,
    createdAt: attachment.createdAt,
  };
}
