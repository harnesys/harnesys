import type { ThreadKind } from '@harnesys/contracts';

export type RuntimeIndexState = 'not-indexed' | 'selected-paths' | 'entire-source';

export interface RuntimePromptSource {
  name: string;
  path: string;
  description: string | null;
  indexState: RuntimeIndexState;
}

export interface RuntimePromptWorktree {
  repository: string;
  branch: string;
  path: string;
}

export interface RuntimePromptPrimarySource {
  name: string;
  kind: 'git' | 'folder';
  branch?: string;
}

export interface RuntimePromptThread {
  id: string;
  kind: ThreadKind;
}

export interface RuntimePromptInfo {
  hostName: string;
  environment: 'host' | 'container';
  primaryDirectory: string;
  primaryKind: 'thread' | 'directory' | 'worktree' | 'source';
  threadDir: string;
  sharedSources: RuntimePromptSource[];
  thread?: RuntimePromptThread;
  worktree?: RuntimePromptWorktree;
  primarySource?: RuntimePromptPrimarySource;
}
