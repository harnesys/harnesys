import type { AgentEngineRef, AgentHook, AgentLevel, MemoryPolicy } from '@harnesys/contracts';
import { validateStructural } from '../application/validate.ts';
import type { ModelRateLimits } from '../ports/models.ts';
import type { PermissionMap } from '../ports/permissions.ts';
import type { ToolExposure } from '../ports/tools.ts';
import { ValidationError } from './errors.ts';
import type { Expr } from './expr.ts';
import type { JsonSchema } from './json-schema.ts';
import type { AgentPacks, PackAssignment, PackConfig, PackConfigIssue } from './pack.ts';
import type { ToolGuardRule } from './tool-guard.ts';
export type InterruptReason =
  | 'human_review'
  | 'policy'
  | 'uncertain_effect'
  | 'definition_migrated'
  | 'work'
  | 'wait';
/** Runtime tuning knobs that are not part of the compaction spec.
 * Every field optional; undefined keeps the runtime default.
 * Written to `config.generation.context`. */
export interface AgentContextSettings {
  /** Anchor context estimates on measured provider usage (default: on). */
  usageAnchor?: boolean;
  /** Continuation attempts after finishReason=length, 0 = finish immediately (default 2). */
  lengthCutContinuations?: number;
  /** Head chars kept per spawn result, 0 = unlimited (default 12000). */
  spawnResultHeadChars?: number;
  /** Tail chars kept per spawn result (default 4000). */
  spawnResultTailChars?: number;
}
export interface AgentGenerationSettings {
  temperature?: number;
  topP?: number;
  frequencyPenalty?: number;
  presencePenalty?: number;
  seed?: number;
  maxTokens?: number;
  contextWindowTokens?: number;
  /** Abort a provider stream that delivers no data for this long (ms). */
  streamIdleTimeoutMs?: number;
  /** Provider retry attempts per transient error (min 1 = no retries, default 6). */
  providerRetryAttempts?: number;
  /** No-activity window for the active model phase before a stall restart (ms). */
  stallTimeoutMs?: number;
  /** Maximum automatic restarts after a stalled/lost/abandoned model call (default 5). */
  stallMaxRestarts?: number;
  /** Structured-output schema repair attempts after an invalid response (default 5). */
  structuredOutputRepairAttempts?: number;
  /** Local rate-limit override; set values replace the model's limits entirely. */
  modelLimits?: ModelRateLimits;
  /** Context-management tuning knobs. */
  context?: AgentContextSettings;
}
export interface AgentModelRef {
  provider: string;
  model: string;
  effort?: string;
  generation?: AgentGenerationSettings;
}
export type PortRef = {
  name: string;
  version?: string;
  spec?: Record<string, unknown>;
} | null;
export interface AgentPaths {
  allow: string[];
  cwd?: string;
}
export interface ToolOutputSettings {
  maxChars?: number;
  headChars?: number;
  tailChars?: number;
  redactSecrets?: boolean;
}
export type RawRequestMode = 'meta' | 'full' | 'off';
export interface AgentObservability {
  rawRequests?: RawRequestMode;
  /** Debug: emit `graph.trace` events for graph node transitions and route decisions. */
  graphTrace?: boolean;
}
export type AgentNodes = Record<string, Node>;
export type AgentEdges = Edge[];
export interface AgentGraph {
  nodes: AgentNodes;
  edges: AgentEdges;
  /** Node id of the default llm:generate node for chat and non-graph model consumers. */
  primary?: string;
}
export type BudgetPolicy = 'ask' | 'error';
export type BudgetLimitKind = 'steps' | 'tokens' | 'deadline';
export interface AgentBudget {
  maxSteps?: number;
  maxTokens?: number;
  deadlineMs?: number;
  policy?: BudgetPolicy;
  warnAtSteps?: number;
  closeOnExhaustion?: boolean;
  extendDefaultPct?: number;
}
export interface BudgetExtension {
  steps?: number;
  tokens?: number;
  ms?: number;
}
export type MapInstruction = string;
export type MapMaxTokensPerItem = number;
export interface ModeCapabilityFields {
  id: string;
  /** Strict subset of the agent's tools. Omitted keeps every agent tool. */
  tools?: string[];
  packs?: Record<string, PackAssignment>;
  disabledTools?: string[];
  exposure?: Record<string, ToolExposure>;
  exposureDefault?: ToolExposure;
}
/** Active mode instructions carried outside the static prompts.
 * The runtime renders them as a tagged user message so mode switches do not
 * invalidate the cached system prompt prefix. */
export interface AgentModePrompt {
  id: string;
  name: string;
  instructions: string;
}
export interface AgentModeDefinition {
  id: string;
  name: string;
  description?: string;
  instructions?: string;
  skills?: string[];
  /** Strict subset of the agent's tools. Omitted keeps every agent tool. */
  tools?: string[];
  packs?: Record<string, PackAssignment | null>;
  disabledTools?: string[];
  exposure?: Record<string, ToolExposure>;
  exposureDefault?: ToolExposure;
  permissions?: PermissionMap;
}

export type AgentPrompts = Record<
  string,
  {
    instructions: string;
  }
>;
export const DEFAULT_MAX_STOP_ATTEMPTS = 3;
export interface AgentDefinition {
  id: string;
  name?: string;
  version?: string;
  level?: AgentLevel;
  prompts: AgentPrompts;
  /** Execution backend. Missing means the built-in graph engine. */
  engine?: AgentEngineRef;
  model?: AgentModelRef;
  models?: Record<string, AgentModelRef>;
  fallback?: AgentModelRef[];
  generation?: AgentGenerationSettings;
  skills?: string[];
  /** Skills force-loaded by the active mode (full body appended as a context event). */
  modeSkills?: string[];
  /** Skills explicitly requested for this run/message (sanctioned one-off). */
  requestedSkills?: string[];
  tools?: string[];
  disallowedTools?: string[];
  mcpServers?: string[];
  toolOutput?: ToolOutputSettings;
  observability?: AgentObservability;
  compaction?: PortRef;
  memoryPolicy?: MemoryPolicy;
  paths?: AgentPaths;
  state?: {
    initial: Record<string, Expr | unknown>;
    reducers?: Record<string, 'replace' | 'merge'>;
  };
  graph: AgentGraph;
  budget?: AgentBudget;
  packs?: AgentPacks;
  packDeclarations?: Record<string, PackAssignment | null>;
  packConfigIssues?: PackConfigIssue[];
  permissions?: PermissionMap;
  /** Declarative tool guard rules (default []), applied before the tool's own gate and permissions. */
  guards?: ToolGuardRule[];
  capabilities?: Record<string, PackConfig | null>;
  hooks?: AgentHook[];
  /** Maximum Stop/SubagentStop hook block retries per run (or per spawn). Default: 3. */
  maxStopAttempts?: number;
  enabledPlugins?: Record<string, boolean>;
  mode?: ModeCapabilityFields;
  modePrompt?: AgentModePrompt;
  exposure?: Record<string, ToolExposure>;
  exposureDefault?: ToolExposure;
}
export interface Edge {
  from: string;
  to: string;
  when?: Expr;
}
export interface ToolCallFixed {
  type: 'tool:call';
  name: string;
  args: Record<string, Expr | unknown>;
  calls?: never;
  concurrency?: never;
  approve?: never;
}
export interface ToolCallBatch {
  type: 'tool:call';
  calls: Expr;
  concurrency: Expr | 'parallel' | 'sequential';
  barrier?: {
    policy: 'all';
  };
  approve?: {
    tools: string[];
    reason: string;
    resumeSchema: JsonSchema;
  };
  name?: never;
  args?: never;
}
export interface NodePlacement {
  node?: string;
  tag?: string;
  sameAsParent?: boolean;
}
export interface GraphRoute {
  key: string;
  label?: string;
  description?: string;
}
export type Node =
  | {
      type: 'core:start';
    }
  | {
      type: 'core:end';
      output?: Expr;
    }
  | {
      type: 'llm:generate';
      model?: string | AgentModelRef;
      prompt: string;
      messages?: Expr;
      tools?: string[];
      output?: JsonSchema;
    }
  | ToolCallFixed
  | ToolCallBatch
  | {
      type: 'control:assign';
      patch: Record<string, Expr | unknown>;
    }
  | {
      type: 'control:route';
      prompt?: Expr;
      routes: GraphRoute[];
      /** A model ref, or the org-decision sentinel to use the org System One decision model. */
      model?: string | AgentModelRef;
      minConfidence?: number;
      /** Default: fail the run. 'default': take the default edge when routing is unavailable or fails. */
      onError?: 'fail' | 'default';
    }
  | {
      type: 'control:spawn';
      calls: Expr;
    }
  | {
      type: 'control:map';
      items: Expr;
      enter: string;
      body: string[];
      concurrency: Expr | 'parallel' | 'sequential';
      barrier?: {
        policy: 'all';
      };
      timeoutMs?: number;
      onTimeout?: 'fail' | 'partial';
      instruction?: MapInstruction;
      maxTokensPerItem?: MapMaxTokensPerItem;
    }
  | {
      type: 'control:yield';
      value?: Expr;
    }
  | {
      type: 'control:goto';
      target: Expr;
    }
  | {
      type: 'control:interrupt';
      reason: InterruptReason;
      resumeSchema: JsonSchema;
    }
  | {
      type: 'control:wait';
      delayMs?: number;
      untilMs?: Expr;
      awaitKey?: Expr;
      timeoutMs?: number;
      onTimeout?: 'fail' | 'continue' | 'interrupt';
      reason?: InterruptReason;
      resumeSchema?: JsonSchema;
    }
  | {
      type: 'control:handoff';
      agentId: string | Expr;
      input: Expr | Record<string, Expr | unknown>;
    }
  | {
      type: `custom:${string}`;
      config?: JsonSchema | unknown;
    };
export function defineAgent(def: AgentDefinition): AgentDefinition {
  const diags = validateStructural(def);
  const errors = diags.filter((d) => d.severity === 'error');
  if (errors.length > 0) {
    throw new ValidationError(errors);
  }
  return JSON.parse(JSON.stringify(def)) as AgentDefinition;
}
