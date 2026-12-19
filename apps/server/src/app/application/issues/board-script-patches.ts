export interface ScriptSettlePatch {
  outcome: 'completed' | 'failed' | 'timeout' | 'cancelled';
  verdict: string | null;
  exitCode: number | null;
  durationMs: number | null;
  summary: string | null;
  diagnostics: unknown;
  stdoutTail: string | null;
  stderrTail: string | null;
  cwd: string | null;
}

export function failedPatch(summary: string): ScriptSettlePatch {
  return {
    outcome: 'failed',
    verdict: null,
    exitCode: null,
    durationMs: 0,
    summary,
    diagnostics: null,
    stdoutTail: null,
    stderrTail: null,
    cwd: null,
  };
}

export function cancelledPatch(reason?: string): ScriptSettlePatch {
  return {
    ...failedPatch(reason === undefined ? 'script cancelled' : `script cancelled: ${reason}`),
    outcome: 'cancelled',
  };
}
