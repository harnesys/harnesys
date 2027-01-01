import type { BudgetExtension, BudgetLimitKind } from './agent-definition.ts';
import type { JsonSchema } from './json-schema.ts';
import type { ToolAskSubject } from './tool-subject.ts';
export const RUNTIME_VERSION = '0.3.0';
export type CommitKind = 'intent' | 'recorded';
export type CursorPhase = 'scheduled' | 'intent' | 'executing' | 'recorded' | 'unknown' | 'failed';
export interface CursorInterrupt {
  interruptId: string;
  reason: string;
  resumeSchema: JsonSchema;
  nodeId: string;
  source?: string;
  tool?: {
    name: string;
    input: unknown;
    toolCallId: string;
    operation?: string;
    subject?: ToolAskSubject;
  };
  output?: unknown;
  waitMode?: 'sleep' | 'gate' | 'await';
  wakeKey?: string;
  onTimeout?: 'fail' | 'continue' | 'interrupt';
  budgetKind?: BudgetLimitKind;
  budgetLimit?: number;
  budgetUsed?: number;
  budgetExtendDefault?: number;
}
export interface Cursor {
  nodes: Record<
    string,
    {
      phase: CursorPhase;
      nodeExecutionId: string;
      attempt?: number;
    }
  >;
  pending?: unknown;
  interrupt?: CursorInterrupt;
  cancellation?: unknown;
  budget?: {
    steps: number;
    tokens: number;
    startedAt: number;
    stops?: number;
    memoryWrites?: number;
    nudges?: number;
    extend?: BudgetExtension;
    deadlineAt?: number;
  };
  barriers?: Record<string, unknown>;
  timers?: {
    id: string;
    fireAt: number;
  }[];
  /** Last llm:generate node executed, used to resume after a Stop block. */
  lastLlmNodeId?: string;
  /** Stop-hook block retries consumed for this run or spawn. */
  stopAttempts?: number;
}
export interface Snapshot {
  sessionId: string;
  runId: string;
  definitionHash: string;
  planHash: string;
  sequence: number;
  status: string;
  runtimeVersion: string;
  initialInput: unknown;
  output?: unknown;
  state: Record<string, unknown>;
  cursor: Cursor;
}
export interface Event {
  eventId: string;
  type: string;
  timestamp: number;
  sessionId: string;
  runId: string;
  agentId: string;
  sequence: number;
  causationId?: string;
  correlationId?: string;
  metadata?: Record<string, unknown>;
}
