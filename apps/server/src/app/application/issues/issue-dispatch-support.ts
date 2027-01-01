import type { Logger } from '@harnesys/brix';
import type { ListRepositoryWorktreesResponse } from '@harnesys/contracts';
import { FleetContentProxyPort } from '../../domain/fleet/fleet-content-proxy.port.ts';
import type { IssueRecord } from '../../domain/issue/issue.ts';
import {
  type IssueWorkspacePlan,
  resolveIssueWorkspacePlan,
} from '../../domain/issue/issue-worktree-binding.ts';
import { MachineConfigPort } from '../../domain/machine/machine-config.port.ts';
import { RepositoryWorktreePort } from '../../domain/source/repository-worktree.port.ts';
import type { RepositoryWorktree } from '../../domain/source/repository-worktree.ts';
import { SourceDriverPort } from '../../domain/source/source-driver.port.ts';
import { SourceMaterializationPort } from '../../domain/source/source-materialization.port.ts';
import { SourceRegistryPort } from '../../domain/source/source-registry.port.ts';
import { hasGitVcs } from '../../domain/source/vcs-capability.ts';
import type { CreateIssueWorktreeUseCase } from './create-issue-worktree.use-case.ts';
import { pickReadyHost, pickRunnableWorktree } from './issue-worktree-binding.ts';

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
  driver: SourceDriverPort;
  contentProxy?: FleetContentProxyPort;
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
    : await sources.findDefaultSource(orgId);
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
  const hostId = await pickReadyHost({
    orgId: input.orgId,
    sourceId,
    materializations: input.materializations,
    localHostId: input.localHostId,
  });
  if (hostId === null) {
    return { plan: 'blocked', sourceId, branch, worktree: null };
  }
  const active = await resolveActiveBranch(input, sourceId, hostId, branch);
  if (active !== null) {
    return active;
  }
  const checkout = await resolveCheckoutBranch({
    orgId: input.orgId,
    sourceId,
    hostId,
    localHostId: input.localHostId,
    worktrees: input.worktrees,
    driver: input.driver,
    ...(input.contentProxy ? { contentProxy: input.contentProxy } : {}),
  });
  const plan = resolveIssueWorkspacePlan({
    branch,
    activeBranch: checkout?.branch ?? null,
    hasWorktree: false,
  });
  if (plan === 'checkout' && checkout !== null) {
    return { plan, sourceId, branch, worktree: checkout.primary };
  }
  if (plan === 'blocked') {
    const failed = await pickFailedWorktree(input.orgId, sourceId, hostId, branch, input.worktrees);
    if (failed !== null) {
      return { plan: 'failed', sourceId, branch, worktree: failed };
    }
  }
  return { plan, sourceId, branch, worktree: null };
}

async function resolveActiveBranch(
  input: ResolveIssueWorkspaceInput,
  sourceId: string,
  hostId: string,
  branch: string,
): Promise<IssueWorkspaceResolution | null> {
  const active = await input.worktrees.findActiveByBranch(input.orgId, sourceId, hostId, branch);
  if (active === null) {
    return null;
  }
  if (active.state === 'creating') {
    return { plan: 'pending', sourceId, branch, worktree: active };
  }
  const worktree = pickRunnableWorktree([active]);
  if (worktree === null) {
    return null;
  }
  return { plan: 'worktree', sourceId, branch, worktree };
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

export interface CheckoutObservation {
  primary: RepositoryWorktree;
  branch: string | null;
}

export async function resolveCheckoutBranch(input: {
  orgId: string;
  sourceId: string;
  hostId: string;
  localHostId: string;
  worktrees: RepositoryWorktreePort;
  driver: SourceDriverPort;
  contentProxy?: FleetContentProxyPort;
}): Promise<CheckoutObservation | null> {
  const primary = await input.worktrees.findPrimary(input.orgId, input.sourceId, input.hostId);
  if (primary === null) {
    return null;
  }
  const branch =
    primary.hostId === input.localHostId
      ? await observeLocalBranch(input.driver, primary.path)
      : await observeRemoteBranch(input.contentProxy, input.orgId, primary);
  return { primary, branch };
}

async function observeLocalBranch(
  driver: SourceDriverPort,
  worktreePath: string,
): Promise<string | null> {
  const observation = await driver.observeWorktree(worktreePath).catch(() => null);
  return observation?.branch ?? null;
}

async function observeRemoteBranch(
  contentProxy: FleetContentProxyPort | undefined,
  orgId: string,
  primary: RepositoryWorktree,
): Promise<string | null> {
  if (!contentProxy) {
    return null;
  }
  try {
    const response = await contentProxy.requestProxy(orgId, primary.hostId, {
      method: 'GET',
      path: `/api/orgs/${orgId}/sources/${primary.sourceId}/worktrees`,
    });
    if (!response.ok) {
      return null;
    }
    const body = (await response.json()) as ListRepositoryWorktreesResponse;
    return body.worktrees.find((item) => item.id === primary.id)?.branch ?? null;
  } catch {
    return null;
  }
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
  return `issue needs a worktree for branch ${branch} — create it on the issue (Create worktree / auto on status)`;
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
  materializations: SourceMaterializationPort;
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
  const hostId = await pickReadyHost({
    orgId,
    sourceId: source.id,
    materializations: deps.materializations,
    localHostId: deps.machineConfig.get().id,
  });
  if (
    hostId !== null &&
    (await deps.worktrees.findActiveByBranch(orgId, source.id, hostId, branch)) !== null
  ) {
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
    if (hostId !== null && started.reserved.hostId !== hostId) {
      return { kind: 'inapplicable' };
    }
    return { kind: 'started' };
  } catch (error: unknown) {
    if (hostId !== null) {
      const concurrent = await deps.worktrees.findActiveByBranch(orgId, source.id, hostId, branch);
      if (concurrent !== null) {
        return { kind: 'active' };
      }
    }
    return {
      kind: 'failed',
      reason: error instanceof Error ? error.message : String(error),
    };
  }
}
