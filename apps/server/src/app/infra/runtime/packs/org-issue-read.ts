import type {
  CapabilityScope,
  IssueDetail,
  IssueListFilter,
  IssueRecord,
  IssueSourceSummary,
} from 'harnesys';
import { issueSourceSummaryOf } from 'harnesys';
import type { IssueWorkflowRunPublic } from '@harnesys/contracts';
import type { OrgIssueDeps } from './org-issue.deps.ts';
import { filterIssueList, issueListRequest } from './org-issue-list.ts';
import type { SourceHostNamesView } from './org-issue-scope.ts';
import {
  hostNamesOf,
  type OrgIssuePortOptions,
  requireRunHost,
  sourceLabels,
} from './org-issue-scope.ts';
import { toToolAttachment, toToolIssue } from './org-issue-tool-mappers.ts';

export async function listSourcesForTool(
  deps: OrgIssueDeps,
  options: OrgIssuePortOptions,
  scope: CapabilityScope,
): Promise<IssueSourceSummary[]> {
  const hostId = requireRunHost(scope);
  const [res, names] = await Promise.all([
    deps.listSources.execute({ orgId: scope.orgId, surfaceHostId: hostId }),
    hostNamesOf(options, scope.orgId),
  ]);
  return res.sources.map((source) => {
    const hostIdOfSource =
      source.distribution.kind === 'host-bound' ? source.distribution.hostId : null;
    const connectionId =
      source.distribution.kind === 'ssh' ? source.distribution.connectionId : null;
    const host = hostOfSource(names, hostIdOfSource, connectionId);
    const summary = issueSourceSummaryOf(source, host);
    return {
      ...summary,
      hostUnavailable: (hostIdOfSource !== null || connectionId !== null) && host === null,
    };
  });
}

function hostOfSource(
  names: SourceHostNamesView | null,
  hostIdOfSource: string | null,
  connectionId: string | null,
): string | null {
  if (hostIdOfSource !== null) {
    return names?.hosts.get(hostIdOfSource) ?? null;
  }
  if (connectionId !== null) {
    return names?.connections.get(connectionId) ?? null;
  }
  return null;
}

export async function listIssuesForTool(
  deps: OrgIssueDeps,
  scope: CapabilityScope,
  filter: IssueListFilter | undefined,
): Promise<IssueRecord[]> {
  const sources = await sourceLabels(deps, scope);
  const res = await deps.listIssues.execute(issueListRequest(scope.orgId, filter));
  return filterIssueList(
    res.items.map((issue) => toToolIssue(issue, sources)),
    filter,
  );
}

export async function getIssueForTool(
  deps: OrgIssueDeps,
  scope: CapabilityScope,
  issueId: string,
  statusKey: string | undefined,
): Promise<IssueDetail> {
  const sources = await sourceLabels(deps, scope);
  const res = await deps.getIssue.execute({
    orgId: scope.orgId,
    issueId,
    statusKey,
  });
  return {
    issue: toToolIssue(res.issue, sources),
    comments: res.comments,
    subtasks: res.subtasks.map((issue) => toToolIssue(issue, sources)),
    dependencies: res.dependencies,
    dependents: res.dependents,
    attachments: res.attachments.map((attachment) => toToolAttachment(attachment, sources)),
    rules: res.rules,
    escalation: res.escalation ?? null,
    lastEscalation: res.lastEscalation ?? null,
    scriptRuns: res.scriptRuns ?? [],
    ...(res.workflowRuns === undefined ? {} : { workflowRuns: res.workflowRuns }),
  } as IssueDetail & { workflowRuns?: IssueWorkflowRunPublic[] };
}
