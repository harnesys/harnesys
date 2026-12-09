import type {
  HookRunStatus,
  TriggerGateVerdict,
  TriggerScriptRunStatus,
  TriggerScriptStage,
} from '@harnesys/contracts';

export interface TriggerScriptRunRow {
  id: string;
  orgId: string;
  instanceId: string;
  addonId: string;
  stage: TriggerScriptStage;
  runId: string | null;
  status: TriggerScriptRunStatus;
  exitCode: number | null;
  durationMs: number;
  cwd: string;
  gateVerdict: TriggerGateVerdict | null;
  summary: string | null;
  stdout: string;
  stderr: string;
  createdAt: string;
}

export interface TriggerScriptRunInput {
  orgId: string;
  instanceId: string;
  addonId: string;
  stage: TriggerScriptStage;
  runId: string | null;
  status: HookRunStatus;
  exitCode: number | null;
  durationMs: number;
  cwd: string;
  gateVerdict: TriggerGateVerdict | null;
  summary: string | null;
  stdout: string;
  stderr: string;
  createdAt: string;
}

export interface TriggerScriptRunStart {
  id: string;
  orgId: string;
  instanceId: string;
  addonId: string;
  stage: TriggerScriptStage;
  runId: string | null;
  cwd: string;
  createdAt: string;
}

export interface TriggerScriptRunLogUpdate {
  orgId: string;
  id: string;
  stdout: string;
  stderr: string;
}

export interface TriggerScriptRunFinish {
  orgId: string;
  id: string;
  status: HookRunStatus;
  exitCode: number | null;
  durationMs: number;
  gateVerdict: TriggerGateVerdict | null;
  summary: string | null;
  stdout: string;
  stderr: string;
}

export interface TriggerScriptPendingPost {
  orgId: string;
  instanceId: string;
  addonId: string;
  runId: string;
  cwd: string;
  postJson: string;
  contextJson: string;
  createdAt: string;
}

export abstract class TriggerScriptRunRepositoryPort {
  abstract record(input: TriggerScriptRunInput): Promise<void>;

  abstract start(input: TriggerScriptRunStart): Promise<void>;

  abstract updateLog(input: TriggerScriptRunLogUpdate): Promise<void>;

  abstract finish(input: TriggerScriptRunFinish): Promise<boolean>;

  abstract interruptRunning(
    orgId: string,
    finishedAt: string,
    startedBefore: string,
  ): Promise<void>;

  abstract list(orgId: string, instanceId: string, limit: number): Promise<TriggerScriptRunRow[]>;

  abstract savePending(input: TriggerScriptPendingPost): Promise<void>;

  abstract takePending(orgId: string, runId: string): Promise<TriggerScriptPendingPost | null>;

  abstract removePendingForInstance(orgId: string, instanceId: string): Promise<void>;

  abstract saveDeferred(orgId: string, itemId: string, inputJson: string): Promise<void>;

  abstract peekDeferred(orgId: string, itemId: string): Promise<string | null>;

  abstract dropDeferred(orgId: string, itemId: string): Promise<void>;
}
