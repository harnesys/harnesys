export type GitFileStatus =
  | 'modified'
  | 'staged'
  | 'added'
  | 'untracked'
  | 'conflicted'
  | 'ignored'
  | 'deleted'
  | 'renamed';
export type GitFileStatusMap = Record<string, GitFileStatus>;
export interface GitFileStatusResponse {
  map: GitFileStatusMap;
  stagedPaths: string[];
  unstagedPaths: string[];
}
export interface GitCommitAuthor {
  name: string;
  email: string;
}
export interface GitCommitSummary {
  sha: string;
  shortSha: string;
  subject: string;
  author: GitCommitAuthor;
  date: string;
  refs: string[];
  parents: string[];
}
export interface GitCommitFileChange {
  path: string;
  previousPath?: string;
  added: number;
  deleted: number;
  status: GitFileStatus;
}
export interface GitCommitDetail {
  commit: GitCommitSummary;
  body: string;
  files: GitCommitFileChange[];
  patch: string;
  truncated: boolean;
}
export interface GitHeadCommit {
  sha: string;
  message: string;
}
export interface GitBranch {
  name: string;
  current: boolean;
  upstream?: string | null;
  ahead?: number;
  behind?: number;
  gone?: boolean;
}
export interface GitRemoteBranches {
  name: string;
  branches: GitBranch[];
}
export interface GitTag {
  name: string;
}
export interface GitBranches {
  local: GitBranch[];
  recent: GitBranch[];
  remotes: GitRemoteBranches[];
  tags: GitTag[];
}
export interface GitCompareResponse {
  ref: string;
  against: string | null;
  patch: string;
  truncated: boolean;
}
export interface GitStatusCounts {
  added: number;
  modified: number;
  deleted: number;
  untracked: number;
  staged: number;
  conflicted: number;
  renamed: number;
}
export interface GitOrgFileStatus {
  sourceId: string;
  map: GitFileStatusMap;
  stagedPaths: string[];
  unstagedPaths: string[];
}
export interface GitSourceSummary {
  sourceId: string;
  isGit: boolean;
  branch?: string;
  head?: string;
  ahead?: number;
  behind?: number;
  skipped?: 'not-materialized' | 'git-error';
  remote?: boolean;
}
export type GitStatusBase =
  | {
      isGit: false;
    }
  | {
      isGit: true;
      branch: string | null;
      detached: boolean;
      head: string | null;
      ahead: number;
      behind: number;
      dirty: boolean;
      dirtyCount: number;
      counts?: GitStatusCounts;
      noCommits: boolean;
    };
export type GitStatusResponse = GitStatusBase & {
  gitVersion?: string | null;
  gitUser?: {
    name: string | null;
    email: string | null;
  } | null;
  remote?: string | null;
  branches?: GitBranches;
};
export interface GitCheckoutRequest {
  branch: string;
}
export interface GitMachineInfo {
  version: string | null;
  userName: string | null;
  userEmail: string | null;
}
export interface GitCreateBranchRequest {
  name: string;
  checkout?: boolean;
  from?: string;
}
export const COMMIT_MESSAGE_DELTA_EVENT = 'commit-message.delta';
export const COMMIT_MESSAGE_DONE_EVENT = 'commit-message.done';
export interface CommitMessageDelta {
  text: string;
}
export interface GitDiffResponse {
  path: string;
  status: GitFileStatus;
  original: string | null;
  current: string | null;
  diff: string | null;
  isBinary: boolean;
  truncated?: boolean;
}

export function countGitFileStatuses(map: GitFileStatusMap): GitStatusCounts {
  const counts: GitStatusCounts = {
    added: 0,
    modified: 0,
    deleted: 0,
    untracked: 0,
    staged: 0,
    conflicted: 0,
    renamed: 0,
  };
  for (const status of Object.values(map)) {
    if (status === 'ignored') {
      continue;
    }
    counts[status] += 1;
  }
  return counts;
}
