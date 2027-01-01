import type {
  CapabilityScope,
  IssueAssignInput,
  IssueAttachmentRecord,
  IssueCreateInput,
  IssueMoveInput,
  IssueNudgeResult,
  IssueRecord,
  IssueRedispatchResult,
  IssueSourceAttachmentInput,
  IssueTransitionResult,
  IssueUpdateInput,
} from 'harnesys';
import type { OrgIssueDeps } from './org-issue.deps.ts';
import { addIssueCommentAsAgent } from './org-issue-comment.ts';
import { issueCreateBody, issueMoveBody, issueUpdateBody } from './org-issue-payload.ts';
import { type OrgIssuePortOptions, resolveSourcePath, sourceLabels } from './org-issue-scope.ts';
import { toToolAttachment, toToolIssue, toToolTransition } from './org-issue-tool-mappers.ts';

export async function createIssueForTool(
  deps: OrgIssueDeps,
  options: OrgIssuePortOptions,
  scope: CapabilityScope,
  input: IssueCreateInput,
): Promise<IssueTransitionResult> {
  const sources = await sourceLabels(deps, scope);
  const sourceId =
    input.sourcePath === undefined
      ? undefined
      : (await resolveSourcePath(options, scope, input.sourcePath, deps)).sourceId;
  const res = await deps.createIssue.execute({
    orgId: scope.orgId,
    actorAgentId: scope.agentId,
    body: issueCreateBody(input, sourceId),
  });
  return {
    ...toToolIssue(res.issue, sources),
    created: res.created,
    ...(res.fireSuppressed !== undefined ? { fireSuppressed: res.fireSuppressed } : {}),
  };
}

export async function updateIssueForTool(
  deps: OrgIssueDeps,
  options: OrgIssuePortOptions,
  scope: CapabilityScope,
  issueId: string,
  patch: IssueUpdateInput,
): Promise<IssueRecord> {
  const sources = await sourceLabels(deps, scope);
  const sourceId = await patchedSourceId(options, scope, patch, deps);
  const res = await deps.updateIssue.execute({
    orgId: scope.orgId,
    issueId,
    actorAgentId: scope.agentId,
    body: issueUpdateBody(patch, sourceId),
  });
  return toToolIssue(res, sources);
}

async function patchedSourceId(
  options: OrgIssuePortOptions,
  scope: CapabilityScope,
  patch: IssueUpdateInput,
  deps: OrgIssueDeps,
): Promise<string | null | undefined> {
  if (patch.sourcePath === undefined) {
    return undefined;
  }
  if (patch.sourcePath === null) {
    return null;
  }
  return (await resolveSourcePath(options, scope, patch.sourcePath, deps)).sourceId;
}

export async function moveIssueForTool(
  deps: OrgIssueDeps,
  scope: CapabilityScope,
  issueId: string,
  input: IssueMoveInput,
): Promise<IssueTransitionResult> {
  const sources = await sourceLabels(deps, scope);
  const moved = await deps.updateStatus.execute({
    orgId: scope.orgId,
    issueId,
    actorAgentId: scope.agentId,
    body: issueMoveBody(input),
  });
  if (input.comment) {
    await addIssueCommentAsAgent(deps.addComment, scope, issueId, input.comment);
  }
  return toToolTransition(moved, sources);
}

export async function assignIssueForTool(
  deps: OrgIssueDeps,
  scope: CapabilityScope,
  issueId: string,
  input: IssueAssignInput,
): Promise<IssueTransitionResult> {
  const sources = await sourceLabels(deps, scope);
  const res = await deps.assignIssue.execute({
    orgId: scope.orgId,
    issueId,
    actorAgentId: scope.agentId,
    body: {
      target: input.target,
      ...(input.note !== undefined ? { note: input.note } : {}),
      ...(input.stopActiveRun === true ? { stopActiveRun: true } : {}),
    },
  });
  return toToolIssue(res.issue, sources);
}

export async function nudgeIssueForTool(
  deps: OrgIssueDeps,
  scope: CapabilityScope,
  issueId: string,
): Promise<IssueNudgeResult> {
  const sources = await sourceLabels(deps, scope);
  const res = await deps.nudgeIssue.execute({
    orgId: scope.orgId,
    issueId,
    actorAgentId: scope.agentId,
  });
  return { ...res, issue: toToolIssue(res.issue, sources) };
}

export async function redispatchIssueForTool(
  deps: OrgIssueDeps,
  scope: CapabilityScope,
  issueId: string,
  agentId: string | undefined,
): Promise<IssueRedispatchResult> {
  const sources = await sourceLabels(deps, scope);
  const res = await deps.redispatchIssue.execute({
    orgId: scope.orgId,
    issueId,
    actorAgentId: scope.agentId,
    body: agentId ? { agentId } : {},
  });
  return { ...res, issue: toToolIssue(res.issue, sources) };
}

export async function addAttachmentForTool(
  deps: OrgIssueDeps,
  options: OrgIssuePortOptions,
  scope: CapabilityScope,
  issueId: string,
  input: IssueSourceAttachmentInput,
): Promise<IssueAttachmentRecord> {
  const sources = await sourceLabels(deps, scope);
  const sourceId =
    input.sourceRoot === undefined
      ? null
      : (await resolveSourcePath(options, scope, input.sourceRoot, deps)).sourceId;
  const res = await deps.addSourceAttachment.execute({
    orgId: scope.orgId,
    issueId,
    threadId: scope.threadId,
    body:
      sourceId === null
        ? {
            filePath: input.filePath,
            ...(input.name ? { name: input.name } : {}),
          }
        : {
            sourceId,
            sourcePath: input.filePath,
            ...(input.name ? { name: input.name } : {}),
          },
  });
  return toToolAttachment(res, sources);
}
