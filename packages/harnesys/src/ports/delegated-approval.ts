export interface DelegatedApprovalTool {
  name: string;
  input: unknown;
  toolCallId: string;
}

export interface DelegatedApprovalAsk {
  runId: string;
  threadId: string;
  parentRunId: string;
  parentAgentId: string;
  agentId: string;
  agentName: string;
  interruptId: string;
  interruptSource: string;
  reason: string;
  tool?: DelegatedApprovalTool;
  fileRuntime: {
    cwd: string;
    runtime: 'host' | 'container';
  };
  signal?: AbortSignal;
}

export type DelegatedApprovalScope = 'once' | 'run' | 'always';

export type DelegatedApprovalOutcome =
  | { status: 'approved'; scope?: DelegatedApprovalScope }
  | { status: 'denied'; note?: string }
  | { status: 'unavailable'; reason: string };

export interface DelegatedApprovalPort {
  ask(input: DelegatedApprovalAsk): Promise<DelegatedApprovalOutcome>;
}
