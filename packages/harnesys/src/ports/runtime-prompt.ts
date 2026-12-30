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

export interface RuntimePromptContainerPeer {
  name: string;
  aliases: string[];
  address: string | null;
}

export interface RuntimePromptContainerNetwork {
  name: string;
  address: string | null;
  peers: RuntimePromptContainerPeer[];
}

export interface RuntimePromptContainer {
  name: string;
  image: string | null;
  dockerDns: boolean;
  network?: RuntimePromptContainerNetwork;
}

export type RuntimePromptIsolation = 'host' | 'container';

export type RuntimePromptDockerStatus = 'available' | 'unavailable' | 'unknown';

export interface RuntimePromptHost {
  os: string;
  arch: string;
  hostname: string;
  user: string | null;
  shell: string | null;
  addresses: string[];
  desktop: boolean;
  docker: RuntimePromptDockerStatus;
  container: RuntimePromptContainer | null;
  remoteHost: string | null;
}

export type RuntimePromptPrimaryKind = 'thread' | 'directory' | 'worktree' | 'source';

export interface RuntimePromptOsSandbox {
  network: 'deny' | 'allow';
}

export interface RuntimePromptInfo {
  hostName: string;
  environment: RuntimePromptIsolation;
  primaryDirectory: string;
  primaryKind: RuntimePromptPrimaryKind;
  threadDir: string;
  sharedSources: RuntimePromptSource[];
  thread?: RuntimePromptThread;
  worktree?: RuntimePromptWorktree;
  primarySource?: RuntimePromptPrimarySource;
  host?: RuntimePromptHost;
  osSandbox?: RuntimePromptOsSandbox;
}
