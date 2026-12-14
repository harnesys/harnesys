import {
  DEFAULT_TOOL_OUTPUT_HEAD_CHARS,
  DEFAULT_TOOL_OUTPUT_MAX_CHARS,
  DEFAULT_TOOL_OUTPUT_TAIL_CHARS,
} from '../constants.ts';
import type { ToolOutputSettings } from './agent-definition.ts';
import { LOAD_SKILL_ALIAS, LOAD_SKILL_TOOL } from './content-guard.ts';

export {
  DEFAULT_TOOL_OUTPUT_HEAD_CHARS,
  DEFAULT_TOOL_OUTPUT_MAX_CHARS,
  DEFAULT_TOOL_OUTPUT_TAIL_CHARS,
};
export interface ResolvedToolOutputSettings {
  maxChars: number;
  headChars: number;
  tailChars: number;
  redactSecrets: boolean;
}
function positiveInt(value: number | undefined | null, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    return fallback;
  }
  return Math.floor(value);
}
const FULL_OUTPUT_TOOLS: ReadonlySet<string> = new Set([LOAD_SKILL_TOOL, LOAD_SKILL_ALIAS]);
/** Tools whose result is the payload itself: clipping would hand the agent instructions cut in half. */
export function keepsFullOutput(toolName: string): boolean {
  return FULL_OUTPUT_TOOLS.has(toolName);
}
export function resolveToolOutputSettings(
  settings?: ToolOutputSettings | null,
): ResolvedToolOutputSettings {
  const maxChars = positiveInt(settings?.maxChars, DEFAULT_TOOL_OUTPUT_MAX_CHARS);
  let headChars = positiveInt(settings?.headChars, DEFAULT_TOOL_OUTPUT_HEAD_CHARS);
  let tailChars = positiveInt(settings?.tailChars, DEFAULT_TOOL_OUTPUT_TAIL_CHARS);
  const kept = headChars + tailChars;
  if (kept > maxChars && kept > 0) {
    const scale = maxChars / kept;
    headChars = Math.max(1, Math.floor(headChars * scale));
    tailChars = Math.max(1, Math.floor(tailChars * scale));
  }
  return { maxChars, headChars, tailChars, redactSecrets: settings?.redactSecrets === true };
}
