export const GIT_STANDARD_HOOKS = [
  'applypatch-msg',
  'pre-applypatch',
  'post-applypatch',
  'pre-commit',
  'pre-merge-commit',
  'prepare-commit-msg',
  'commit-msg',
  'post-commit',
  'pre-rebase',
  'post-checkout',
  'post-merge',
  'pre-push',
  'pre-receive',
  'update',
  'proc-receive',
  'post-receive',
  'post-update',
  'reference-transaction',
  'push-to-checkout',
  'pre-auto-gc',
  'post-rewrite',
  'sendemail-validate',
  'fsmonitor-watchman',
  'p4-changelist',
  'p4-prepare-changelist',
  'p4-post-changelist',
  'p4-pre-submit',
  'post-index-change',
] as const;
export type GitStandardHookName = (typeof GIT_STANDARD_HOOKS)[number];

export const GIT_HOOK_CONTENT_MAX = 64 * 1024;
export const GIT_HOOKS_CUSTOM_PATH_MAX = 256;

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
