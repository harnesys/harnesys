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

export interface GitSummaryMeta {
  branch: string | null;
  head: string | null;
  ahead: number;
  behind: number;
  remote: boolean;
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

export interface GitDiffResponse {
  path: string;
  status: GitFileStatus;
  original: string | null;
  current: string | null;
  diff: string | null;
  isBinary: boolean;
  truncated?: boolean;
}

export type GitHooksMode = 'default' | 'custom' | 'disabled';

export interface GitHookInfo {
  name: string;
  enabled: boolean;
  size: number;
  standard: boolean;
}

export interface GitHooksState {
  mode: GitHooksMode;
  customPath: string | null;
  savedCustomPath: string | null;
  hooksDir: string;
  hooks: GitHookInfo[];
}

export interface GitHookContent {
  name: string;
  content: string;
  enabled: boolean;
}
