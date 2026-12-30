import type { SandboxPolicy } from '@harnesys/contracts';
import { DEFAULT_JOURNAL_BATCH, DEFAULT_LIVE_FLUSH_MS } from '../constants.ts';
import type { AgentDefinition } from '../domain/agent-definition.ts';
import type { HookBinding } from '../domain/hook.ts';
import type { PackRegistration } from '../domain/pack.ts';
import type { ProcessJobTarget } from '../domain/process-job.ts';
import type { AutoModePort } from '../ports/auto-mode.ts';
import type { ContentGuardPort } from '../ports/content-guard.ts';
import type { AgentsResolve } from '../ports/create-runtime.ts';
import type { DelegatedAccessResolver } from '../ports/delegated-access.ts';
import type { DelegatedApprovalPort } from '../ports/delegated-approval.ts';
import type { FileAccessPolicy } from '../ports/file-access.ts';
import type { HarnessRuntimePort } from '../ports/harness.ts';
import type { ContextFileRunEntry } from '../ports/llm-plan.ts';
import type { Logger } from '../ports/logger.ts';
import type { ModelGatePorts } from '../ports/model-concurrency.ts';
import type { ModelsPort, ProviderConfig } from '../ports/models.ts';
import type { PathsConfig } from '../ports/paths.ts';
import type { PermissionGrantsPort } from '../ports/permission-grants-port.ts';
import type { PermissionMap } from '../ports/permissions.ts';
import type { RunEventStore } from '../ports/run-event-store.ts';
import type { RunLifecycleStore } from '../ports/run-lifecycle-store.ts';
import type { RuntimePromptInfo } from '../ports/runtime-prompt.ts';
import type { RuntimeState } from '../ports/runtime-state.ts';
import type { SessionEvent } from '../ports/session.ts';
import type { SkillRegistry } from '../ports/skills.ts';
import type { RunToolControl, ToolDefinition } from '../ports/tools.ts';
import type { CapabilitySet, CapabilityUniverse } from './capability-set.ts';
import type { CompactionRequestChannel, CompactionRequestSettle } from './compaction/request.ts';
import type { BackgroundReportInput, BackgroundSpawnHandle, ChildRunner } from './graph-spawn.ts';
import type { SteerMessage } from './graph-steer.ts';
import type { HookRunReport } from './hooks/bus.ts';
import type { HookEmitCtx } from './hooks/emit-hook.ts';
import type { HookHttpFetch } from './hooks/executors.ts';
import type { LiveCapabilitySource } from './live-capabilities.ts';
import type { LlmNoteProvider } from './llm-notes.ts';
export interface DeliverySettings {
  liveFlushMs: number;
  journalBatch: number;
}
export const DEFAULT_DELIVERY_SETTINGS: DeliverySettings = {
  liveFlushMs: DEFAULT_LIVE_FLUSH_MS,
  journalBatch: DEFAULT_JOURNAL_BATCH,
};
export interface RunEngineDeps {
  lifecycle: RunLifecycleStore;
  events: RunEventStore;
  instanceId: string;
  leaseTtlMs?: number;
  renewMs?: number;
  delivery?: () => DeliverySettings;
  live?: (threadId: string, runId: string, events: SessionEvent[]) => void;
  models: ProviderConfig[] | ModelsPort;
  toolRegistry: Map<string, ToolDefinition>;
  toolMessages: 'barrier' | 'ordered';
  mergeState?: (key: string, a: unknown, b: unknown) => unknown;
  modelGate?: ModelGatePorts;
  packRegistrations?: PackRegistration[];
  skills?: SkillRegistry;
  agents: AgentsResolve;
  hooks?: HookBinding[];
  hookHttpFetch?: HookHttpFetch;
  childRunner?: ChildRunner;
  delegatedApprovals?: DelegatedApprovalPort;
  harness?: HarnessRuntimePort;
  backgroundReport?: (input: BackgroundReportInput) => void;
  logger?: Logger;
}
export interface RunTargetOpts {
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
  pathDirs?: string[];
  env?: Record<string, string>;
  channelNote?: string;
  channelFacts?: string;
  contextNote?: string;
  contextEntries?: ContextFileRunEntry[];
  process?: ProcessJobTarget;
  osSandbox?: SandboxPolicy;
  fileAccess?: FileAccessPolicy;
  delegatedAccessFor?: DelegatedAccessResolver;
  permissionGrants?: PermissionGrantsPort;
  autoMode?: AutoModePort;
  runtime?: RuntimePromptInfo;
  scope?: unknown;
  steerMessages?: () => Promise<SteerMessage[]>;
  steerFor?: (runId: string) => Promise<SteerMessage[]>;
  ackSteerMessages?: (itemIds: string[]) => Promise<void>;
  runControl?: RunToolControl;
  awaitGuard?: (wakeKey: string) => string | null | Promise<string | null>;
  compactionRequest?: CompactionRequestChannel;
  settleCompactionRequest?: CompactionRequestSettle;
}
export interface RunEngine {
  execute(runId: string, opts: RunTargetOpts): Promise<void>;
  isActive(runId: string): boolean;
  abort(runId: string, reason?: string): void;
  stop(reason?: string): void;
  whenIdle(): Promise<void>;
  close(): void;
  backgroundListByThread(threadId: string): BackgroundSpawnHandle[];
}
