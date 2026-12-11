import { access } from 'node:fs/promises';
import { Injectable } from '@harnesys/brix';
import { MachineConfigPort } from '../../domain/machine/machine-config.port.ts';
import { GitVcsPort } from '../../domain/source/git-vcs.port.ts';
import type { GitStatusCounts, GitStatusResponse } from '../../domain/source/git-vcs.types.ts';
import { RepositoryWorktreePort } from '../../domain/source/repository-worktree.port.ts';
import { SourceRegistryPort } from '../../domain/source/source-registry.port.ts';
import { hasGitVcs } from '../../domain/source/vcs-capability.ts';
import {
  type GitSourceSummary,
  type GitSummaryCounts,
  mergeSummaryResults,
} from './git-summary.util.ts';
import { GitWorktreeResolver } from './git-worktree-resolver.ts';

export interface GetOrgGitSummaryInput {
  orgId: string;
}

@Injectable()
export class GetOrgGitSummaryUseCase {
  constructor(
    private readonly sources: SourceRegistryPort,
    private readonly worktrees: RepositoryWorktreePort,
    private readonly resolver: GitWorktreeResolver,
    private readonly machineConfig: MachineConfigPort,
    private readonly git: GitVcsPort,
  ) {}

  async execute(input: GetOrgGitSummaryInput): Promise<GitSourceSummary[]> {
    const hostId = this.machineConfig.get().id;
    const records = (await this.sources.list(input.orgId)).filter((record) => hasGitVcs(record));
    const results = await Promise.all(
      records.map((record) => this.summarizeOne(input.orgId, record.id, hostId)),
    );
    return mergeSummaryResults(results);
  }

  private async summarizeOne(
    orgId: string,
    sourceId: string,
    hostId: string,
  ): Promise<GitSourceSummary> {
    const primary = await this.worktrees.findPrimary(orgId, sourceId, hostId);
    if (!primary) {
      return { sourceId, isGit: false, skipped: 'not-materialized' };
    }
    let cwd: string;
    try {
      ({ cwd } = await this.resolver.resolve(orgId, sourceId, {
        hostId,
        worktreeId: primary.id,
      }));
    } catch {
      return { sourceId, isGit: false, skipped: 'git-error' };
    }
    const exists = await access(cwd).then(
      () => true,
      () => false,
    );
    if (!exists) {
      return { sourceId, isGit: false, skipped: 'not-materialized' };
    }
    try {
      const status = await this.git.getStatus(cwd);
      return toSourceSummary(sourceId, status);
    } catch {
      return { sourceId, isGit: false, skipped: 'git-error' };
    }
  }
}

function toSourceSummary(sourceId: string, status: GitStatusResponse): GitSourceSummary {
  if (!status.isGit) {
    return { sourceId, isGit: false };
  }
  const counts = toSummaryCounts(status.counts);
  return {
    sourceId,
    isGit: true,
    branch: status.branch ?? undefined,
    head: status.head ?? undefined,
    dirtyCount: status.dirtyCount,
    ahead: status.ahead,
    behind: status.behind,
    noCommits: status.noCommits || undefined,
    truncated: status.truncated || undefined,
    counts,
    remote: status.remote != null,
  };
}

function toSummaryCounts(counts: GitStatusCounts | undefined): GitSummaryCounts | undefined {
  if (!counts) {
    return undefined;
  }
  return {
    modified: counts.modified + counts.deleted,
    staged: counts.staged + counts.added + counts.renamed,
    untracked: counts.untracked,
    conflicted: counts.conflicted,
  };
}
