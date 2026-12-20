export type AddonTriggerScriptShell = 'bash' | 'zsh' | 'sh' | 'powershell';

export interface AddonTriggerScript {
  command: string;
  args?: string[];
  shell?: AddonTriggerScriptShell;
  timeoutS?: number;
  env?: Record<string, string>;
}

export type AddonTriggerGate =
  | { on: 'exit-code'; pass?: number[] }
  | { on: 'stdout'; match: 'contains' | 'regex'; value: string }
  | { on: 'json'; path: string; op: 'truthy' | 'exists' | 'equals'; value?: unknown };

export interface AddonTriggerPre {
  script: AddonTriggerScript;
  gate?: AddonTriggerGate;
  onError?: 'skip-run' | 'run-with-note' | 'ignore';
  injectStdout?: boolean;
  onWorkspaceMissing?: 'skip-run' | 'fail';
}

export interface AddonTriggerPost {
  script: AddonTriggerScript;
  when?: 'always' | 'success' | 'failure';
}

export interface AddonTriggerScripts {
  acknowledged?: boolean;
  pre?: AddonTriggerPre;
  post?: AddonTriggerPost;
  agent?: 'always' | 'conditional' | 'never';
  escalate?: { onFailure?: boolean; gate?: AddonTriggerGate };
}

export type AddonTriggerWorkspace =
  | { kind: 'inherit' }
  | { kind: 'thread' }
  | { kind: 'folder'; path: string; hostId?: string }
  | { kind: 'source'; sourceId: string; subpath?: string }
  | { kind: 'worktree'; sourceId: string; worktreeId: string; subpath?: string };

export interface AddonTriggerThreadTarget {
  kind?: 'thread';
  threadId: string;
  agentId: string;
  modeId?: string;
  workspace?: AddonTriggerWorkspace;
  scripts?: AddonTriggerScripts;
}

export interface AddonTriggerScriptTarget {
  kind: 'script';
  workspace: AddonTriggerWorkspace;
  scripts: AddonTriggerScripts;
}

export interface AddonTriggerWorkflowTarget {
  kind: 'workflow';
  workflowId: string;
  workflowVersion?: string;
  args?: Record<string, unknown>;
}

export type AddonTriggerTarget =
  | AddonTriggerThreadTarget
  | AddonTriggerScriptTarget
  | AddonTriggerWorkflowTarget;
