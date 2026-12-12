import type {
  AgentSourcePathPort,
  CapabilityScope,
  IssueSourceAttachmentInput,
  ResolvedSourcePathRef,
} from 'harnesys';
import {
  RunHostUnknownException,
  SourceMutationUnsupportedException,
} from '../../../domain/source/source-path.error.ts';
import type { OrgIssueDeps } from './org-issue.deps.ts';
import type { IssueSourceLabel, IssueSourceLabels } from './org-issue-tool-mappers.ts';
import type { SourceHostNames } from './org-sources.pack.port.ts';

export interface OrgIssuePortOptions {
  paths?: AgentSourcePathPort;
  hostNames?: SourceHostNames;
}

export interface SourceHostNamesView {
  hosts: ReadonlyMap<string, string>;
  connections: ReadonlyMap<string, string>;
}

export function requireRunHost(scope: CapabilityScope): string {
  const hostId = scope.hostId;
  if (hostId === undefined || hostId === null || hostId === '') {
    throw new RunHostUnknownException();
  }
  return hostId;
}

export async function sourceLabels(
  deps: OrgIssueDeps,
  scope: CapabilityScope,
): Promise<IssueSourceLabels> {
  const hostId = requireRunHost(scope);
  const res = await deps.listSources.execute({ orgId: scope.orgId, surfaceHostId: hostId });
  const labels = new Map<string, IssueSourceLabel>();
  for (const source of res.sources) {
    labels.set(source.id, {
      name: source.name,
      path: source.pathKind === 'local' ? source.path : null,
    });
  }
  return labels;
}

export async function resolveSourcePath(
  options: OrgIssuePortOptions,
  scope: CapabilityScope,
  path: string,
  deps?: OrgIssueDeps,
): Promise<ResolvedSourcePathRef> {
  if (options.paths !== undefined) {
    return await options.paths.resolvePath({
      orgId: scope.orgId,
      hostId: scope.hostId ?? null,
      path,
      allow: 'source',
    });
  }
  if (deps !== undefined) {
    const listed = await deps.listSources.execute({
      orgId: scope.orgId,
      surfaceHostId: scope.hostId ?? null,
    });
    const normalized = path.replace(/\/+$/, '');
    const match = listed.sources.find(
      (source) => source.path !== null && source.path.replace(/\/+$/, '') === normalized,
    );
    if (match?.path != null) {
      return {
        kind: 'source',
        sourceId: match.id,
        sourceName: match.name,
        sourcePath: match.path,
        worktree: null,
      };
    }
  }
  throw new SourceMutationUnsupportedException(
    'source paths cannot be resolved in this runtime; report it to the user instead of retrying',
  );
}

export async function attachmentSourceId(
  options: OrgIssuePortOptions,
  scope: CapabilityScope,
  input: IssueSourceAttachmentInput,
  deps?: OrgIssueDeps,
): Promise<string> {
  if (input.sourceRoot === undefined) {
    throw new SourceMutationUnsupportedException(
      'snapshot attachments from the run root need the run-root attachment path; report it to the user',
    );
  }
  return (await resolveSourcePath(options, scope, input.sourceRoot, deps)).sourceId;
}

export async function hostNamesOf(
  options: OrgIssuePortOptions,
  orgId: string,
): Promise<SourceHostNamesView | null> {
  if (options.hostNames === undefined) {
    return null;
  }
  const [hosts, connections] = await Promise.all([
    options.hostNames.hosts(orgId),
    options.hostNames.connections(orgId),
  ]);
  return { hosts, connections };
}
