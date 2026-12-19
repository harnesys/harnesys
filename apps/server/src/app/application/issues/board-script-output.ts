import type { ScriptSettledOutcome } from '@harnesys/contracts';

export interface BoardScriptProcessFacts {
  exitCode: number | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
  aborted: boolean;
  spawnError?: string;
  durationMs: number;
}

export interface BoardScriptResult {
  outcome: ScriptSettledOutcome;
  verdict: string | null;
  exitCode: number | null;
  durationMs: number;
  summary: string | null;
  diagnostics: unknown;
  stdoutTail: string | null;
  stderrTail: string | null;
}

const TAIL_CHARS = 2000;
const SUMMARY_CHARS = 500;

interface ResultBase {
  exitCode: number | null;
  durationMs: number;
  stdoutTail: string | null;
  stderrTail: string | null;
  verdict: null;
  diagnostics: unknown;
}

function tailOf(text: string): string | null {
  const trimmed = text.trim();
  if (trimmed.length === 0) {
    return null;
  }
  return trimmed.length <= TAIL_CHARS ? trimmed : trimmed.slice(-TAIL_CHARS);
}

function clipSummary(text: string): string {
  const compact = text.replace(/\s+/g, ' ').trim();
  return compact.length <= SUMMARY_CHARS ? compact : `${compact.slice(0, SUMMARY_CHARS - 1)}…`;
}

function parseOutput(stdout: string): Record<string, unknown> | null {
  const trimmed = stdout.trim();
  if (trimmed.length === 0) {
    return null;
  }
  try {
    const parsed: unknown = JSON.parse(trimmed);
    return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

function stringField(doc: Record<string, unknown>, key: string): string | null {
  const value = doc[key];
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null;
}

function baseOf(facts: BoardScriptProcessFacts): ResultBase {
  return {
    exitCode: facts.exitCode,
    durationMs: facts.durationMs,
    stdoutTail: tailOf(facts.stdout),
    stderrTail: tailOf(facts.stderr),
    verdict: null,
    diagnostics: null,
  };
}

function exitFailure(facts: BoardScriptProcessFacts, base: ResultBase): BoardScriptResult {
  let detail = '';
  if (facts.stderr.trim().length > 0) {
    detail = facts.stderr;
  } else if (facts.stdout.trim().length > 0) {
    detail = facts.stdout;
  }
  const head = detail.length > 0 ? `: ${clipSummary(detail)}` : '';
  return {
    ...base,
    outcome: 'failed',
    summary: clipSummary(`exit ${facts.exitCode ?? 'signal'}${head}`),
  };
}

function declaredVerdictResult(
  doc: Record<string, unknown> | null,
  declaredVerdicts: readonly string[],
  base: ResultBase,
): BoardScriptResult {
  if (doc === null) {
    return {
      ...base,
      outcome: 'failed',
      summary: 'invalid script output: expected one JSON object on stdout',
    };
  }
  const verdict = stringField(doc, 'verdict');
  if (verdict === null) {
    return {
      ...base,
      outcome: 'failed',
      summary: 'invalid script output: missing string field "verdict"',
    };
  }
  if (!declaredVerdicts.includes(verdict)) {
    return {
      ...base,
      outcome: 'failed',
      summary: clipSummary(
        `invalid script verdict "${verdict}": expected one of ${declaredVerdicts.join(', ')}`,
      ),
    };
  }
  return {
    ...base,
    outcome: 'completed',
    verdict,
    summary: stringField(doc, 'summary') ?? stringField(doc, 'message'),
    diagnostics: doc.diagnostics ?? null,
  };
}

function undeclaredVerdictResult(
  doc: Record<string, unknown> | null,
  facts: BoardScriptProcessFacts,
  base: ResultBase,
): BoardScriptResult {
  if (doc === null) {
    return {
      ...base,
      outcome: 'completed',
      summary: facts.stdout.trim().length > 0 ? clipSummary(facts.stdout) : null,
    };
  }
  return {
    ...base,
    outcome: 'completed',
    verdict: stringField(doc, 'verdict'),
    summary: stringField(doc, 'summary') ?? stringField(doc, 'message'),
    diagnostics: doc.diagnostics ?? null,
  };
}

/**
 * Interprets one board script process result. Transport failures (spawn, timeout,
 * non-zero exit) stay separate from business verdicts, which are read only from a
 * single JSON document on stdout of an exit-0 run.
 */
export function interpretBoardScriptResult(input: {
  facts: BoardScriptProcessFacts;
  declaredVerdicts: readonly string[];
}): BoardScriptResult {
  const { facts, declaredVerdicts } = input;
  const base = baseOf(facts);
  if (facts.spawnError !== undefined) {
    return {
      ...base,
      outcome: 'failed',
      summary: clipSummary(`spawn failed: ${facts.spawnError}`),
    };
  }
  if (facts.timedOut) {
    return { ...base, outcome: 'timeout', summary: 'script timed out' };
  }
  if (facts.aborted) {
    return { ...base, outcome: 'cancelled', summary: 'script cancelled' };
  }
  if (facts.exitCode !== 0) {
    return exitFailure(facts, base);
  }
  const doc = parseOutput(facts.stdout);
  return declaredVerdicts.length > 0
    ? declaredVerdictResult(doc, declaredVerdicts, base)
    : undeclaredVerdictResult(doc, facts, base);
}
