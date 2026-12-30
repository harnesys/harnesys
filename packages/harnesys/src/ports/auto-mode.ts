import type { ToolAskSubject } from '../domain/tool-subject.ts';

export type AutoModeVerdict = 'allow' | 'ask' | 'deny';

export interface AutoModeAssessInput {
  agentId: string;
  tool: string;
  args: unknown;
  operation?: string;
  subject?: ToolAskSubject;
  cwd?: string;
  runId?: string;
  threadId?: string;
}

export interface AutoModeDecision {
  verdict: AutoModeVerdict;
  reason?: string;
  model?: string;
}

/** Server-owned classifier for pending permission asks. Absent or throwing means ask the user. */
export interface AutoModePort {
  assess(input: AutoModeAssessInput): Promise<AutoModeDecision | undefined>;
}
