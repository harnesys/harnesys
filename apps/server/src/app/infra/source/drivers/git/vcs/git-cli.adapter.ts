import { Injectable } from '@harnesys/brix';
import type {
  GitIdentity,
  GitMachineInfo,
  VcsProbeRaw,
} from '../../../../../domain/source/git-vcs.port.ts';
import { GitVcsPort } from '../../../../../domain/source/git-vcs.port.ts';
import type {
  GitBranches,
  GitCommitDetail,
  GitCommitSummary,
  GitCompareResponse,
  GitDiffResponse,
  GitFileStatusResponse,
  GitHeadCommit,
  GitHookContent,
  GitHooksMode,
  GitHooksState,
  GitStatusResponse,
  GitSummaryMeta,
} from '../../../../../domain/source/git-vcs.types.ts';
import { GitOperationException } from '../../../../../domain/source/source.error.ts';
import { assertSafeGitRemoteUrl } from '../git-run.ts';
import { getAheadBehind } from './git-ahead-behind.ts';
import {
  checkoutBranch,
  createBranch,
  listBranches,
  mergeBranch,
  validateBranchName,
} from './git-branches.ts';
import { commitChanges, discardPaths, stagePaths, unstagePaths } from './git-changes.ts';
import { getCommitDiff } from './git-commit-diff.ts';
import { getDiff } from './git-diff.ts';
import { execGit, execGitTrim } from './git-exec.ts';
import { deleteHook, getHook, getHooks, putHook, setHooksConfig } from './git-hooks.ts';
import { getHeadCommitMessage, getLog, getShow, revertCommit } from './git-log.ts';
import { readMachineInfo, writeGlobalIdentity } from './git-machine.ts';
import { compareRefs, deleteTag, rebaseBranch, renameBranch } from './git-ref-actions.ts';
import {
  deleteRemoteBranch,
  fetchRemote,
  pullRemote,
  pushRef,
  pushRemote,
  updateLocalBranch,
} from './git-remote.ts';
import { type GitStatusCache, getFileStatus, getStatus, refreshFileStatus } from './git-status.ts';
import { getSummaryMeta } from './git-summary-meta.ts';

@Injectable()
export class GitCliAdapter extends GitVcsPort {
  private readonly statusCache: GitStatusCache = new Map();
  private gitVersionCache: string | null | undefined = undefined;

  async probe(cwd: string): Promise<VcsProbeRaw> {
    const safeCwd = await this.resolveCwd(cwd);
    const inside = await execGitTrim(safeCwd, ['rev-parse', '--is-inside-work-tree']).catch(
      () => 'false',
    );
    if (inside !== 'true') {
      return { isGit: false, defaultBranch: null, remoteUrl: null };
    }
    const defaultBranch = await execGitTrim(safeCwd, ['symbolic-ref', '--short', 'HEAD']).catch(
      () => '',
    );
    const remoteUrl = await execGitTrim(safeCwd, ['config', '--get', 'remote.origin.url']).catch(
      () => '',
    );
    return {
      isGit: true,
      defaultBranch: defaultBranch || null,
      remoteUrl: remoteUrl || null,
    };
  }

  async getStatus(cwd: string): Promise<GitStatusResponse> {
    const safeCwd = await this.resolveCwd(cwd);
    return getStatus(
      safeCwd,
      (c) => getAheadBehind(c),
      () => this.getVersion(),
      (c) => this.listBranches(c),
    );
  }

  async getFileStatus(cwd: string): Promise<GitFileStatusResponse> {
    const safeCwd = await this.resolveCwd(cwd);
    return getFileStatus(safeCwd, this.statusCache);
  }

  async refreshFileStatus(
    cwd: string,
    changedPaths: string[],
  ): Promise<GitFileStatusResponse | null> {
    const safeCwd = await this.resolveCwd(cwd);
    return refreshFileStatus(safeCwd, this.statusCache, changedPaths);
  }

  async getSummaryMeta(cwd: string): Promise<GitSummaryMeta | null> {
    const safeCwd = await this.resolveCwd(cwd);
    return getSummaryMeta(safeCwd);
  }

  async listBranches(cwd: string): Promise<GitBranches> {
    const safeCwd = await this.resolveCwd(cwd);
    return listBranches(safeCwd);
  }

  async checkout(cwd: string, branch: string): Promise<void> {
    const safeCwd = await this.resolveCwd(cwd);
    await checkoutBranch(safeCwd, branch);
    this.statusCache.clear();
  }

  async merge(cwd: string, branch: string): Promise<void> {
    const safeCwd = await this.resolveCwd(cwd);
    await mergeBranch(safeCwd, branch);
    this.statusCache.clear();
  }

  async createBranch(cwd: string, name: string, checkout: boolean, from?: string): Promise<void> {
    const safeCwd = await this.resolveCwd(cwd);
    await createBranch(safeCwd, name, checkout, from);
    this.statusCache.clear();
  }

  async stage(cwd: string, paths: string[]): Promise<void> {
    const safeCwd = await this.resolveCwd(cwd);
    await stagePaths(safeCwd, paths);
    this.statusCache.clear();
  }

  async unstage(cwd: string, paths: string[]): Promise<void> {
    const safeCwd = await this.resolveCwd(cwd);
    await unstagePaths(safeCwd, paths);
    this.statusCache.clear();
  }

  async discard(cwd: string, paths: string[], untrackedPaths: string[]): Promise<void> {
    const safeCwd = await this.resolveCwd(cwd);
    await discardPaths(safeCwd, paths, untrackedPaths);
    this.statusCache.clear();
  }

  async commit(cwd: string, message: string, paths?: string[], amend?: boolean): Promise<void> {
    const safeCwd = await this.resolveCwd(cwd);
    await commitChanges(safeCwd, message, paths, amend);
    this.statusCache.clear();
  }

  async log(cwd: string, limit: number): Promise<GitCommitSummary[]> {
    const safeCwd = await this.resolveCwd(cwd);
    return getLog(safeCwd, limit);
  }

  async show(cwd: string, sha: string): Promise<GitCommitDetail> {
    const safeCwd = await this.resolveCwd(cwd);
    return getShow(safeCwd, sha);
  }

  async headMessage(cwd: string): Promise<GitHeadCommit | null> {
    const safeCwd = await this.resolveCwd(cwd);
    return getHeadCommitMessage(safeCwd);
  }

  async revert(cwd: string, sha: string): Promise<void> {
    const safeCwd = await this.resolveCwd(cwd);
    await revertCommit(safeCwd, sha);
    this.statusCache.clear();
  }

  async getMachineInfo(): Promise<GitMachineInfo> {
    return readMachineInfo(() => this.getVersion());
  }

  async setIdentity(identity: GitIdentity): Promise<GitMachineInfo> {
    await writeGlobalIdentity(identity);
    return this.getMachineInfo();
  }

  async push(cwd: string): Promise<void> {
    const safeCwd = await this.resolveCwd(cwd);
    await pushRemote(safeCwd);
    this.statusCache.clear();
  }

  async pull(cwd: string): Promise<void> {
    const safeCwd = await this.resolveCwd(cwd);
    await pullRemote(safeCwd);
    this.statusCache.clear();
  }

  async fetch(cwd: string): Promise<void> {
    const safeCwd = await this.resolveCwd(cwd);
    await fetchRemote(safeCwd);
    this.statusCache.clear();
  }

  async init(cwd: string): Promise<void> {
    const safeCwd = await this.resolveCwd(cwd);
    const existing = await getStatus(
      safeCwd,
      (c) => getAheadBehind(c),
      () => this.getVersion(),
      (c) => this.listBranches(c),
    );
    if (existing.isGit) {
      return;
    }
    const res = await execGit(safeCwd, ['init']);
    if (res.code !== 0) {
      const err = (res.stderr + res.stdout).trim();
      throw new Error(err || `git init failed (${res.code})`);
    }
    this.statusCache.clear();
  }

  async setRemote(cwd: string, name: string, url: string): Promise<void> {
    const safeCwd = await this.resolveCwd(cwd);
    if (!name || name.startsWith('-') || !/^[a-zA-Z0-9._-]+$/.test(name)) {
      throw new GitOperationException(`invalid remote name: ${name}`);
    }
    assertSafeGitRemoteUrl(url);
    const added = await execGit(safeCwd, ['remote', 'add', '--', name, url]);
    if (added.code !== 0) {
      const updated = await execGit(safeCwd, ['remote', 'set-url', '--', name, url]);
      if (updated.code !== 0) {
        throw new Error((updated.stderr + updated.stdout).trim() || 'git remote set-url failed');
      }
    }
  }

  async getDiff(cwd: string, filePath: string): Promise<GitDiffResponse> {
    const safeCwd = await this.resolveCwd(cwd);
    return getDiff(safeCwd, filePath);
  }

  async getCommitDiff(cwd: string, paths: string[]): Promise<string> {
    const safeCwd = await this.resolveCwd(cwd);
    return getCommitDiff(safeCwd, paths);
  }

  async validateBranchName(cwd: string, name: string): Promise<boolean> {
    const safeCwd = await this.resolveCwd(cwd);
    return validateBranchName(safeCwd, name);
  }

  async renameBranch(cwd: string, oldName: string, newName: string): Promise<void> {
    const safeCwd = await this.resolveCwd(cwd);
    await renameBranch(safeCwd, oldName, newName);
    this.statusCache.clear();
  }

  async deleteTag(cwd: string, tag: string): Promise<void> {
    const safeCwd = await this.resolveCwd(cwd);
    await deleteTag(safeCwd, tag);
    this.statusCache.clear();
  }

  async rebase(cwd: string, onto: string): Promise<void> {
    const safeCwd = await this.resolveCwd(cwd);
    await rebaseBranch(safeCwd, onto);
    this.statusCache.clear();
  }

  async compare(cwd: string, ref: string, against?: string): Promise<GitCompareResponse> {
    const safeCwd = await this.resolveCwd(cwd);
    return compareRefs(safeCwd, ref, against);
  }

  async pushRef(cwd: string, input: { ref: string; tag?: boolean }): Promise<void> {
    const safeCwd = await this.resolveCwd(cwd);
    await pushRef(safeCwd, input);
    this.statusCache.clear();
  }

  async deleteRemoteBranch(cwd: string, remote: string, branch: string): Promise<void> {
    const safeCwd = await this.resolveCwd(cwd);
    await deleteRemoteBranch(safeCwd, remote, branch);
    this.statusCache.clear();
  }

  async updateBranch(cwd: string, branch: string): Promise<void> {
    const safeCwd = await this.resolveCwd(cwd);
    await updateLocalBranch(safeCwd, branch);
    this.statusCache.clear();
  }

  private async getVersion(): Promise<string | null> {
    if (this.gitVersionCache !== undefined) {
      return this.gitVersionCache;
    }
    try {
      const out = await execGitTrim(process.cwd(), ['--version']);
      this.gitVersionCache = out || null;
      return this.gitVersionCache;
    } catch {
      this.gitVersionCache = null;
      return null;
    }
  }

  private resolveCwd(cwd: string): Promise<string> {
    if (cwd.includes('\0')) {
      return Promise.reject(new Error('invalid cwd'));
    }
    return Promise.resolve(cwd);
  }

  async getHooks(cwd: string): Promise<GitHooksState> {
    const safeCwd = await this.resolveCwd(cwd);
    return getHooks(safeCwd);
  }

  async getHook(cwd: string, name: string): Promise<GitHookContent> {
    const safeCwd = await this.resolveCwd(cwd);
    return getHook(safeCwd, name);
  }

  async putHook(
    cwd: string,
    name: string,
    input: { content?: string; enabled?: boolean },
  ): Promise<void> {
    const safeCwd = await this.resolveCwd(cwd);
    await putHook(safeCwd, name, input);
    this.statusCache.clear();
  }

  async deleteHook(cwd: string, name: string): Promise<void> {
    const safeCwd = await this.resolveCwd(cwd);
    await deleteHook(safeCwd, name);
    this.statusCache.clear();
  }

  async setHooksConfig(cwd: string, input: { mode: GitHooksMode; path?: string }): Promise<void> {
    const safeCwd = await this.resolveCwd(cwd);
    await setHooksConfig(safeCwd, input);
    this.statusCache.clear();
  }
}
