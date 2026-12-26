import type { CapabilitySet, CapabilityUniverse } from '../application/capability-set.ts';
import type { HookRunReport } from '../application/hooks/bus.ts';
import type { HookEmitCtx } from '../application/hooks/emit-hook.ts';
import type { LiveCapabilitySource } from '../application/live-capabilities.ts';
import type { LlmNoteProvider } from '../application/llm-notes.ts';
import type { AgentDefinition } from '../domain/agent-definition.ts';
import type { HookBinding } from '../domain/hook.ts';
import type { PackRegistration } from '../domain/pack.ts';
import type { ContentGuardPort } from './content-guard.ts';
import type { AgentsResolve } from './create-runtime.ts';
import type { DelegatedAccessResolver } from './delegated-access.ts';
import type { FileAccessPolicy } from './file-access.ts';
import type { ContextFileRunEntry } from './llm-plan.ts';
import type { PathsConfig } from './paths.ts';
import type { PermissionMap } from './permissions.ts';
import type { RuntimePromptInfo } from './runtime-prompt.ts';
import type { RuntimeState } from './runtime-state.ts';
import type { SkillRegistry } from './skills.ts';
export interface RunTarget {
  state: RuntimeState;
  agent: AgentDefinition;
  agents?: AgentsResolve;
  permissions?: PermissionMap;
  paths?: PathsConfig;
  notes?: LlmNoteProvider[];
  packs?: PackRegistration[];
  capabilitySet?: CapabilitySet;
  universe?: CapabilityUniverse;
  liveCapabilities?: LiveCapabilitySource;
  liveCapabilityRevision?: number;
  skills?: SkillRegistry;
  hooks?: HookBinding[];
  hooksEmit?: HookEmitCtx;
  hookReport?: (report: HookRunReport) => void;
  contentGuard?: ContentGuardPort;
  binDirs?: string[];
  scope?: unknown;
  channelNote?: string;
  channelFacts?: string;
  contextNote?: string;
  contextEntries?: ContextFileRunEntry[];
  fileAccess?: FileAccessPolicy;
  delegatedAccessFor?: DelegatedAccessResolver;
  runtime?: RuntimePromptInfo;
}
export interface RunTargets {
  resolve(threadId: string, runId?: string): Promise<RunTarget | null>;
}
