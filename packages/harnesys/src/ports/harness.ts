import type { AgentDefinition } from '../domain/agent-definition.ts';
import type { Attachment } from '../domain/attachment.ts';
import type { PathsConfig } from './paths.ts';
import type { PermissionMap } from './permissions.ts';
import type { PendingSessionEvent } from './run-event-store.ts';

export interface HarnessTurnInput {
  text: string;
  attachments?: Attachment[];
}

export interface HarnessResumeAnswer {
  askId: string;
  payload?: unknown;
  rejected?: boolean;
  note?: string;
}

export interface HarnessRunInput {
  orgId: string;
  runId: string;
  threadId: string;
  agent: AgentDefinition;
  driver: string;
  model?: string;
  effort?: string;
  mode?: string;
  options?: Record<string, unknown>;
  /** First turn input; null on resume after an ask. */
  input: HarnessTurnInput | null;
  resume?: HarnessResumeAnswer | null;
  cwd: string;
  env?: Record<string, string>;
  permissions?: PermissionMap;
  paths?: PathsConfig;
  signal?: AbortSignal;
  /** Living agents persist their native session; eval uses ephemeral sessions. */
  persistSession: boolean;
}

export type HarnessStreamEvent = PendingSessionEvent;

export interface HarnessRunHandle {
  readonly events: AsyncIterable<HarnessStreamEvent>;
  cancel(reason?: string): Promise<void>;
}

/**
 * Runs one Harnesys turn on an external harness. The implementation owns native
 * session lifecycle, permission transport and event normalization; the core run
 * engine owns persistence, audit, cancellation and run lifecycle.
 */
export interface HarnessRuntimePort {
  run(input: HarnessRunInput): Promise<HarnessRunHandle>;
}
