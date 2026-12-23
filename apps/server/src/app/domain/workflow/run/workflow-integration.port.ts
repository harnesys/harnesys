import type { WorkflowHttpMethod } from '@harnesys/contracts';

export interface WorkflowHttpRequestInput {
  orgId: string;
  runId: string;
  stepPathKey: string;
  attempt: number;
  method: WorkflowHttpMethod;
  url: string;
  headers: Record<string, string>;
  query?: Record<string, string>;
  body?: string;
  timeoutMs: number;
  signal?: AbortSignal;
}

export type WorkflowHttpRunOutcome =
  | {
      status: 'ok';
      statusCode: number;
      ok: boolean;
      headers: Record<string, string>;
      body: unknown;
      durationMs: number;
    }
  | {
      status: 'failed';
      message: string;
      details?: Record<string, unknown>;
      durationMs: number;
    }
  | { status: 'timeout'; durationMs: number }
  | { status: 'cancelled'; reason?: string }
  | { status: 'unavailable'; message: string; details?: Record<string, unknown> };

export abstract class WorkflowHttpExecutorPort {
  abstract execute(input: WorkflowHttpRequestInput): Promise<WorkflowHttpRunOutcome>;
}

export interface WorkflowToolCallRequest {
  orgId: string;
  runId: string;
  stepPathKey: string;
  attempt: number;
  name: string;
  input: unknown;
  timeoutMs: number;
  actor?: { kind: string; id: string; agentId?: string };
  threadId?: string;
}

export type WorkflowToolCallOutcome =
  | { status: 'ok'; output: unknown }
  | { status: 'failed'; message: string; details?: Record<string, unknown> }
  | { status: 'timeout'; durationMs: number }
  | { status: 'cancelled'; reason?: string }
  | { status: 'unavailable'; message: string };

export abstract class WorkflowToolExecutorPort {
  abstract execute(input: WorkflowToolCallRequest): Promise<WorkflowToolCallOutcome>;
}
