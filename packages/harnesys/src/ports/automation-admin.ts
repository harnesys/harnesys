import type {
  EventCatalogEntry,
  TriggerFireLogEntry,
  TriggerScriptRunList,
  TriggerScriptTestResponse,
} from '@harnesys/contracts';

export interface AutomationActionDescriptor {
  id: string;
  title: string;
  description?: string;
  inputSchema?: Record<string, unknown>;
}

export interface AutomationTriggerKind {
  addonId: string;
  addonTitle: string;
  kind: string;
  title: string;
  description?: string;
  configFields?: unknown[];
  connection?: string;
  standard?: unknown;
  limits?: unknown;
  actions?: AutomationActionDescriptor[];
}

export interface AutomationInstance {
  instanceId: string;
  addonId: string;
  kind: string;
  label: string;
  enabled: boolean;
  once: boolean;
  archivedAt: string | null;
  instructions: string;
  config: Record<string, unknown>;
  target: Record<string, unknown> | null;
  targetKind?: 'thread' | 'script' | 'notify' | 'workflow';
  channel?: string | null;
  /** Set when the stored thread target no longer exists in the org. */
  targetMissing?: boolean;
  /** Human-readable explanation for targetMissing, ready to relay to the agent. */
  targetWarning?: string;
  /** The create collapsed onto an existing instance with the same clientKey. */
  deduplicated?: boolean;
  actions?: AutomationActionDescriptor[];
  createdAt: string;
  updatedAt: string;
}

export interface AutomationCreateInput {
  addonId?: string;
  kind?: string;
  label: string;
  config?: Record<string, unknown>;
  instructions?: string;
  target: Record<string, unknown>;
  originThreadId?: string;
  clientKey?: string;
  enabled?: boolean;
  once?: boolean;
}

export interface AutomationUpdateInput {
  instanceId: string;
  label?: string;
  config?: Record<string, unknown>;
  instructions?: string;
  target?: Record<string, unknown>;
  replaceTarget?: boolean;
  originThreadId?: string;
  enabled?: boolean;
  once?: boolean;
}

export interface AutomationListOptions {
  /** Undefined lists live instances; true lists archived instances only. */
  archived?: boolean;
}

export interface AutomationOrgContext {
  timezone: string;
}

export interface AutomationScriptTestInput {
  script: Record<string, unknown>;
  gate?: Record<string, unknown>;
}

export interface AutomationFiresInput {
  instanceId?: string;
  limit?: number;
  outcome?: string;
  sinceMs?: number;
}

export abstract class AutomationAdminPort {
  abstract listKinds(orgId: string): Promise<AutomationTriggerKind[]>;

  abstract list(orgId: string, options?: AutomationListOptions): Promise<AutomationInstance[]>;

  abstract get(orgId: string, instanceId: string): Promise<AutomationInstance | null>;

  abstract create(orgId: string, input: AutomationCreateInput): Promise<AutomationInstance>;

  abstract update(orgId: string, input: AutomationUpdateInput): Promise<AutomationInstance>;

  abstract orgContext(orgId: string): Promise<AutomationOrgContext>;

  abstract setEnabled(orgId: string, instanceId: string, enabled: boolean): Promise<void>;

  abstract archive(orgId: string, instanceId: string): Promise<void>;

  abstract restore(orgId: string, instanceId: string): Promise<void>;

  abstract remove(orgId: string, instanceId: string): Promise<void>;

  abstract action(
    orgId: string,
    instanceId: string,
    action: string,
    input?: Record<string, unknown>,
  ): Promise<unknown>;

  abstract scriptRuns(
    orgId: string,
    instanceId: string,
    limit: number,
  ): Promise<TriggerScriptRunList>;

  abstract testScript(
    orgId: string,
    instanceId: string,
    input: AutomationScriptTestInput,
  ): Promise<TriggerScriptTestResponse>;

  abstract fires(orgId: string, input: AutomationFiresInput): Promise<TriggerFireLogEntry[]>;

  abstract events(orgId: string): Promise<EventCatalogEntry[]>;
}
