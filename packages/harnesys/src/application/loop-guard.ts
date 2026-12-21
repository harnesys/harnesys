export const NUDGE_AFTER_IDENTICAL_CALLS = 4;
export const STOP_AFTER_IDENTICAL_CALLS = 8;
export const NUDGE_AFTER_SAME_FAILURES = 2;
export const STOP_AFTER_SAME_FAILURES = 5;
export const MAX_FAILURE_PREVIEW_CHARS = 400;
export interface LoopGuardState {
  streak: number;
  tool: string;
  signature: string;
  failureStreak: number;
  failureTool: string;
  failureSignature: string;
  failureError: string;
}
export function createLoopGuardState(): LoopGuardState {
  return {
    streak: 0,
    tool: '',
    signature: '',
    failureStreak: 0,
    failureTool: '',
    failureSignature: '',
    failureError: '',
  };
}
function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(canonicalize);
  }
  if (value !== null && typeof value === 'object') {
    const source = value as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(source).sort()) {
      out[key] = canonicalize(source[key]);
    }
    return out;
  }
  return value;
}
export function toolCallSignature(name: string, args: unknown): string {
  return JSON.stringify({ name, args: canonicalize(args ?? {}) });
}
export function recordToolCall(state: LoopGuardState, name: string, signature: string): void {
  if (signature === state.signature) {
    state.streak += 1;
    return;
  }
  state.streak = 1;
  state.tool = name;
  state.signature = signature;
}
function normalizeFailureText(errorText: string): string {
  const normalized = errorText.trim().replace(/\s+/g, ' ');
  return normalized.length > 0 ? normalized : '(empty error)';
}
function failurePreview(errorText: string): string {
  const normalized = normalizeFailureText(errorText);
  if (normalized.length <= MAX_FAILURE_PREVIEW_CHARS) {
    return normalized;
  }
  return `${normalized.slice(0, MAX_FAILURE_PREVIEW_CHARS - 1)}…`;
}
export function resetToolResultFailures(state: LoopGuardState): void {
  state.failureStreak = 0;
  state.failureTool = '';
  state.failureSignature = '';
  state.failureError = '';
}
export function recordToolResult(state: LoopGuardState, name: string, errorText?: string): void {
  if (errorText === undefined) {
    resetToolResultFailures(state);
    return;
  }
  const signature = normalizeFailureText(errorText);
  if (
    state.failureStreak > 0 &&
    state.failureTool === name &&
    state.failureSignature === signature
  ) {
    state.failureStreak += 1;
    state.failureError = failurePreview(signature);
    return;
  }
  state.failureStreak = 1;
  state.failureTool = name;
  state.failureSignature = signature;
  state.failureError = failurePreview(signature);
}
