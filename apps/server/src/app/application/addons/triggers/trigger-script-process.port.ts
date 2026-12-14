import type { TriggerScript } from '@harnesys/contracts';

export interface TriggerScriptRunMeta {
  orgId: string;
  addonId: string;
  instanceId: string;
  triggerId: string;
  label?: string;
  stage: 'pre' | 'post';
  test?: boolean;
}

export interface TriggerScriptProcessInput {
  script: TriggerScript;
  cwd: string;
  stdin: string;
  meta: TriggerScriptRunMeta;
  env?: Record<string, string>;
  signal?: AbortSignal;
  onOutput?: (stream: 'stdout' | 'stderr', chunk: string) => void;
  captureLimitChars?: number;
}

export interface TriggerScriptProcessResult {
  exitCode: number | null;
  stdout: string;
  stderr: string;
  durationMs: number;
  timedOut: boolean;
  aborted: boolean;
  spawnError?: string;
}

export abstract class TriggerScriptProcessPort {
  abstract run(input: TriggerScriptProcessInput): Promise<TriggerScriptProcessResult>;
}
