import { basename, dirname } from 'node:path';
import type { Logger } from '@harnesys/brix';
import type { IssueRecord } from '../../domain/issue/issue.ts';
import {
  type IssueWorkspacePlan,
  resolveIssueWorkspacePlan,
} from '../../domain/issue/issue-worktree-binding.ts';
import { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import { MachineConfigPort } from '../../domain/machine/machine-config.port.ts';
import { RepositoryWorktreePort } from '../../domain/source/repository-worktree.port.ts';
import type { RepositoryWorktree } from '../../domain/source/repository-worktree.ts';
import { SourceDriverPort } from '../../domain/source/source-driver.port.ts';
import { SourceMaterializationPort } from '../../domain/source/source-materialization.port.ts';
import { SourceRegistryPort } from '../../domain/source/source-registry.port.ts';
import { hasGitVcs } from '../../domain/source/vcs-capability.ts';
import type { CreateIssueWorktreeUseCase } from './create-issue-worktree.use-case.ts';
import { pickRunnableWorktree } from './issue-worktree-binding.ts';

export type IssueDispatchPlan = IssueWorkspacePlan | 'unbound';

export interface IssueWorkspaceResolution {
  plan: IssueDispatchPlan;
  sourceId: string | null;
  branch: string | null;
  worktree: RepositoryWorktree | null;
}

export interface ResolveIssueWorkspaceInput {
  orgId: string;
  localHostId: string;
  issue: IssueRecord;
  sources: SourceRegistryPort;
  worktrees: RepositoryWorktreePort;
  materializations: SourceMaterializationPort;
  layout: HostFsLayoutPort;
  driver: SourceDriverPort;
}

export interface OpenIssueRef {
  id: string;
  title: string;
  sourceId: string | null;
  branch: string | null;
  closedAt: string | null;
}

export async function resolveDispatchSource(
  sources: SourceRegistryPort,
  orgId: string,
  issue: IssueRecord,
) {
  return issue.sourceId !== null
    ? await sources.findById(orgId, issue.sourceId)
    : await sources.findManagedWorkspace(orgId);
}

export function issueBranchOf(issue: IssueRecord): string | null {
  return issue.branch?.trim() || null;
}

export async function resolveIssueWorkspace(
  input: ResolveIssueWorkspaceInput,
): Promise<IssueWorkspaceResolution> {
  const sourceId =
    (await resolveDispatchSource(input.sources, input.orgId, input.issue))?.id ?? null;
  const branch = issueBranchOf(input.issue);
  if (branch === null) {
    return { plan: 'unbound', sourceId, branch: null, worktree: null };
  }
  if (sourceId === null) {
    return { plan: 'blocked', sourceId: null, branch, worktree: null };
  }
  const active = await input.worktrees.findActiveByBranch(
    input.orgId,
    sourceId,
    input.localHostId,
    branch,
  );
  if (active !== null) {
    if (active.state === 'creating') {
      return { plan: 'pending', sourceId, branch, worktree: active };
    }
    const worktree = pickRunnableWorktree([active]);
    if (worktree !== null) {
      return { plan: 'worktree', sourceId, branch, worktree };
    }
  }
  const activeBranch = await resolveCheckoutBranch({
    orgId: input.orgId,
    sourceId,
    localHostId: input.localHostId,
    materializations: input.materializations,
    layout: input.layout,
    driver: input.driver,
  });
  const plan = resolveIssueWorkspacePlan({ branch, activeBranch, hasWorktree: false });
  if (plan === 'blocked') {
    const failed = await pickFailedWorktree(
      input.orgId,
      sourceId,
      input.localHostId,
      branch,
      input.worktrees,
    );
    if (failed !== null) {
      return { plan: 'failed', sourceId, branch, worktree: failed };
    }
  }
  return { plan, sourceId, branch, worktree: null };
}

async function pickFailedWorktree(
  orgId: string,
  sourceId: string,
  hostId: string,
  branch: string,
  worktrees: RepositoryWorktreePort,
): Promise<RepositoryWorktree | null> {
  const rows = await worktrees.listForHost(orgId, sourceId, hostId);
  return rows.find((row) => row.state === 'failed' && row.branch === branch) ?? null;
}

export async function resolveCheckoutBranch(input: {
  orgId: string;
  sourceId: string;
  localHostId: string;
  materializations: SourceMaterializationPort;
  layout: HostFsLayoutPort;
  driver: SourceDriverPort;
}): Promise<string | null> {
  const materialization = await input.materializations.find(
    input.orgId,
    input.sourceId,
    input.localHostId,
  );
  const localPath = materialization?.state === 'ready' ? materialization.localPath : null;
  if (!localPath) {
    return null;
  }
  const observation = await input.driver
    .observeWorktree(
      {
        bareRepoPath: input.layout.orgSourceDir(input.orgId, input.sourceId),
        worktreesRoot: dirname(localPath),
      },
      basename(localPath),
    )
    .catch(() => null);
  return observation?.branch ?? null;
}

export function pickCheckoutSibling(
  rows: OpenIssueRef[],
  issue: IssueRecord,
  sourceId: string | null,
  branch: string | null,
): OpenIssueRef | null {
  if (sourceId === null || branch === null) {
    return null;
  }
  const target = branch.trim().toLowerCase();
  return (
    rows.find(
      (row) =>
        row.id !== issue.id &&
        row.closedAt === null &&
        row.sourceId === sourceId &&
        (row.branch?.trim().toLowerCase() ?? '') === target,
    ) ?? null
  );
}

export function blockedWorktreeNotificationText(branch: string): string {
  return `issue needs a worktree for branch ${branch} — create it on the issue (Create now / auto on status)`;
}

export function checkoutSiblingNotificationText(sibling: OpenIssueRef, branch: string): string {
  return `open issue "${sibling.title}" (${sibling.id}) also uses branch ${branch} — the checkout is shared, run them sequentially or give this issue its own worktree`;
}

export function worktreeAutoCreateFailedText(branch: string, lastErrorCode: string | null): string {
  return `worktree auto-create for branch ${branch} failed: ${lastErrorCode ?? 'WORKTREE_FAILED'} — create it manually on the issue`;
}

export function shouldAutoCreateWorktree(input: {
  issue: IssueRecord;
  enteredStatusKey: string;
}): boolean {
  const hook = input.issue.worktreeOnStatus?.trim();
  return (
    hook !== undefined &&
    hook !== '' &&
    hook === input.enteredStatusKey &&
    input.issue.sourceId !== null &&
    issueBranchOf(input.issue) !== null
  );
}

export interface EnsureIssueWorktreeDeps {
  sources: SourceRegistryPort;
  worktrees: RepositoryWorktreePort;
  machineConfig: MachineConfigPort;
  createIssueWorktree: Pick<CreateIssueWorktreeUseCase, 'start'>;
  logger: Logger;
}

export type EnsureIssueWorktreeOutcome =
  | { kind: 'started' }
  | { kind: 'active' }
  | { kind: 'inapplicable' }
  | { kind: 'failed'; reason: string };

export async function ensureIssueWorktree(
  deps: EnsureIssueWorktreeDeps,
  orgId: string,
  issue: IssueRecord,
): Promise<EnsureIssueWorktreeOutcome> {
  if (issue.sourceId === null) {
    return { kind: 'inapplicable' };
  }
  const source = await resolveDispatchSource(deps.sources, orgId, issue);
  const branch = issueBranchOf(issue);
  if (source === null || branch === null || !hasGitVcs(source)) {
    return { kind: 'inapplicable' };
  }
  const hostId = deps.machineConfig.get().id;
  if ((await deps.worktrees.findActiveByBranch(orgId, source.id, hostId, branch)) !== null) {
    return { kind: 'active' };
  }
  try {
    const started = await deps.createIssueWorktree.start({ orgId, issueId: issue.id, body: {} });
    started.settled.catch((error: unknown) => {
      deps.logger.warn(
        {
          orgId,
          issueId: issue.id,
          branch,
          reason: error instanceof Error ? error.message : String(error),
        },
        'worktree auto-create failed',
      );
    });
    if (started.reserved.hostId !== hostId) {
      return { kind: 'inapplicable' };
    }
    return { kind: 'started' };
  } catch (error: unknown) {
    const concurrent = await deps.worktrees.findActiveByBranch(orgId, source.id, hostId, branch);
    if (concurrent !== null) {
      return { kind: 'active' };
    }
    return {
      kind: 'failed',
      reason: error instanceof Error ? error.message : String(error),
    };
  }
}
