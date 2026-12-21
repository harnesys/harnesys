import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { resolveWorkdirPathAsync } from '../adapters/actions/path-resolve.ts';
import type { ToolOutputSettings } from '../domain/agent-definition.ts';
import { guardSeamOfTool } from '../domain/content-guard.ts';
import {
  keepsFullOutput,
  type ResolvedToolOutputSettings,
  resolveToolOutputSettings,
} from '../domain/tool-output.ts';
import type { ContentGuardPort } from '../ports/content-guard.ts';
import type { PathsConfig } from '../ports/paths.ts';
import { redactSecrets } from './redact-secrets.ts';
import { buildToolMessage, type ToolMessage } from './tool-message.ts';
export function serializeToolOutput(value: unknown): string {
  if (typeof value === 'string') {
    return value;
  }
  if (value == null) {
    return '';
  }
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}
const TOOL_OUTPUTS_DIR = 'tool-outputs';
function toolOutputRelPath(sessionId: string, fileName: string): string {
  return `.harnesys/threads/${sessionId}/${TOOL_OUTPUTS_DIR}/${fileName}`;
}
function toolOutputFileName(toolName: string, toolCallId: string): string {
  return `${safeSegment(toolName, 'tool')}-${safeSegment(toolCallId, 'call')}.txt`;
}
export interface SpillInput {
  fileName: string;
  text: string;
  sessionId: string;
  paths?: PathsConfig;
}
export async function spillTextToFile(input: SpillInput): Promise<string | null> {
  const fileName = safeSegment(input.fileName, 'output');
  const threadDir = input.paths?.threadDir;
  if (threadDir) {
    const absolute = path.join(threadDir, TOOL_OUTPUTS_DIR, fileName);
    await mkdir(path.dirname(absolute), { recursive: true });
    await Bun.write(absolute, input.text);
    return absolute;
  }
  const cwd = input.paths?.cwd;
  if (!cwd || !input.sessionId) {
    return null;
  }
  const absolute = await resolveWorkdirPathAsync(cwd, toolOutputRelPath(input.sessionId, fileName));
  await mkdir(path.dirname(absolute), { recursive: true });
  await Bun.write(absolute, input.text);
  return absolute;
}
export async function presentToolOutput(input: {
  value: unknown;
  toolName: string;
  toolCallId: string;
  sessionId: string;
  paths?: PathsConfig;
  settings?: ToolOutputSettings | null;
}): Promise<string> {
  const text = serializeToolOutput(input.value);
  const settings = resolveToolOutputSettings(input.settings);
  const safe = settings.redactSecrets ? redactSecrets(text) : text;
  if (safe.length <= settings.maxChars || keepsFullOutput(input.toolName)) {
    return safe;
  }
  let savedPath: string | null = null;
  try {
    savedPath = await spillTextToFile({
      paths: input.paths,
      sessionId: input.sessionId,
      fileName: toolOutputFileName(input.toolName, input.toolCallId),
      text: safe,
    });
  } catch {
    savedPath = null;
  }
  if (input.value !== null && typeof input.value === 'object') {
    const preview = structuredPreview(safe, settings, savedPath);
    if (preview !== null) {
      return preview;
    }
  }
  return formatClipped(safe, settings, savedPath);
}
export interface ToolOutputContext {
  sessionId: string;
  paths?: PathsConfig;
  toolOutput?: ToolOutputSettings | null;
  guard?: ContentGuardPort;
}
export async function presentCallOutput(
  ctx: ToolOutputContext,
  call: {
    id: string;
    name: string;
  },
  value: unknown,
): Promise<string> {
  return await presentToolOutput({
    value,
    toolName: call.name,
    toolCallId: call.id,
    sessionId: ctx.sessionId,
    paths: ctx.paths,
    settings: ctx.toolOutput,
  });
}
export async function presentCallResult(
  ctx: ToolOutputContext,
  call: {
    id: string;
    name: string;
    args?: unknown;
  },
  result: {
    result: unknown;
    approval?: string;
  },
): Promise<ToolMessage> {
  const output = await presentCallOutput(ctx, call, result.result);
  const target = guardTargetOf(call.args, ctx.paths?.cwd);
  const screened =
    ctx.guard === undefined
      ? output
      : (
          await ctx.guard.screen({
            seam: guardSeamOfTool(call.name),
            text: output,
            tool: call.name,
            callId: call.id,
            ...(target === undefined ? {} : { target }),
          })
        ).text;
  return buildToolMessage({
    toolCallId: call.id,
    name: call.name,
    content: result.approval === undefined ? screened : `${result.approval}\n${screened}`,
  });
}
export function spilledOutputLine(textLength: number, savedPath: string | null): string {
  return savedPath
    ? `Full output (${textLength} chars) saved to ${savedPath}. The view above is head + tail; read the file only if you need the omitted middle.`
    : `Full output (${textLength} chars) could not be saved to a file.`;
}
function formatClipped(
  text: string,
  settings: ResolvedToolOutputSettings,
  savedPath: string | null,
): string {
  const head = text.slice(0, settings.headChars);
  const tail = text.slice(-settings.tailChars);
  const omitted = Math.max(0, text.length - settings.headChars - settings.tailChars);
  return `${head}\n\n… ${omitted} chars omitted …\n\n${tail}\n\n${spilledOutputLine(text.length, savedPath)}`;
}
function guardTargetOf(args: unknown, cwd: string | undefined): string | undefined {
  if (args === null || typeof args !== 'object' || Array.isArray(args)) {
    return undefined;
  }
  const record = args as Record<string, unknown>;
  for (const key of ['path', 'url', 'target', 'file', 'dir']) {
    const value = record[key];
    if (typeof value === 'string' && value.trim() !== '') {
      return absoluteTargetOf(value, cwd);
    }
  }
  return undefined;
}

function absoluteTargetOf(value: string, cwd: string | undefined): string {
  if (value.includes('://') || path.isAbsolute(value) || cwd === undefined) {
    return value;
  }
  return path.resolve(cwd, value);
}

function safeSegment(value: string, fallback: string): string {
  const cleaned = value.replace(/[^\w.-]+/g, '-').replace(/^-+|-+$/g, '');
  return cleaned || fallback;
}

function structuredPreview(
  safe: string,
  settings: ResolvedToolOutputSettings,
  savedPath: string | null,
): string | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(safe);
  } catch {
    return null;
  }
  let budget = Math.max(32, Math.floor(settings.maxChars * 0.75));
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const pruned = pruneValue(parsed, budget);
    const envelope = {
      _truncated: true,
      _originalChars: safe.length,
      _omittedChars: Math.max(0, safe.length - (JSON.stringify(pruned.value)?.length ?? 0)),
      _spilledTo: savedPath,
      _note:
        'Tool output exceeded toolOutput.maxChars. This is a valid JSON preview; nested _truncated, _omittedItems, _omittedKeys and string markers show what was omitted. The full redacted output is in _spilledTo when available.',
      preview: pruned.value,
    };
    const out = JSON.stringify(envelope, null, 2);
    if (out.length <= settings.maxChars) {
      return out;
    }
    budget = Math.floor(budget * 0.55);
    if (budget < 16) {
      break;
    }
  }
  const minimal = JSON.stringify(
    {
      _truncated: true,
      _originalChars: safe.length,
      _spilledTo: savedPath,
      _previewOmitted: true,
      _note:
        'Tool output exceeded toolOutput.maxChars and the preview did not fit; read _spilledTo when available.',
    },
    null,
    2,
  );
  return minimal.length <= settings.maxChars ? minimal : null;
}

function pruneValue(value: unknown, budget: number): { value: unknown } {
  const full = JSON.stringify(value);
  if ((full?.length ?? 0) <= budget) {
    return { value };
  }
  if (typeof value === 'string') {
    return { value: truncateString(value, budget) };
  }
  if (Array.isArray(value)) {
    const wrapperOverhead = 72;
    const itemsBudget = Math.max(0, budget - wrapperOverhead);
    const items: unknown[] = [];
    let used = 2;
    let omitted = 0;
    for (let index = 0; index < value.length; index += 1) {
      const item = value[index];
      const compact = JSON.stringify(item);
      const size = (compact?.length ?? 0) + 1;
      if (used + size <= itemsBudget) {
        items.push(item);
        used += size;
      } else if (items.length === 0 && itemsBudget > 40) {
        const partial = pruneValue(item, Math.max(0, itemsBudget - 2)).value;
        const partialSize = JSON.stringify(partial)?.length ?? 0;
        if (partialSize > 0 && partialSize <= itemsBudget) {
          items.push(partial);
          used += partialSize + 1;
        }
        omitted = value.length - items.length;
        break;
      } else {
        omitted = value.length - index;
        break;
      }
    }
    if (omitted === 0) {
      return { value: items };
    }
    const wrapped = {
      _truncated: true,
      _omittedItems: omitted,
      items,
    };
    if ((JSON.stringify(wrapped)?.length ?? 0) <= budget) {
      return { value: wrapped };
    }
    return { value: { _truncated: true, _omittedItems: omitted } };
  }
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>);
    const kept: Record<string, unknown> = {};
    const omittedKeys: string[] = [];
    let used = 2;
    const overhead = 96;
    const keysBudget = Math.max(0, budget - overhead);
    for (const [key, item] of entries) {
      const keyCost = JSON.stringify(key).length + 2;
      const compact = JSON.stringify(item);
      const size = keyCost + (compact?.length ?? 0) + 1;
      if (used + size <= keysBudget) {
        kept[key] = item;
        used += size;
      } else if (Object.keys(kept).length === 0 && keysBudget > keyCost + 32) {
        const partial = pruneValue(item, Math.max(0, keysBudget - keyCost - 2)).value;
        const partialSize = JSON.stringify(partial)?.length ?? 0;
        if (partialSize > 0 && keyCost + partialSize <= keysBudget) {
          kept[key] = partial;
          used += keyCost + partialSize + 1;
          continue;
        }
        omittedKeys.push(key);
      } else {
        omittedKeys.push(key);
      }
    }
    if (omittedKeys.length === 0) {
      return { value: kept };
    }
    const wrapped = {
      _truncated: true,
      _omittedKeys: omittedKeys,
      ...kept,
    };
    return { value: wrapped };
  }
  return { value };
}

function truncateString(value: string, budget: number): string {
  const as_json = JSON.stringify(value);
  if ((as_json?.length ?? 0) <= budget) {
    return value;
  }
  const markerFor = (omitted: number): string => `… [${omitted} chars omitted] …`;
  if (budget <= 8) {
    return '';
  }
  let available = Math.max(0, budget - 2 - markerFor(value.length).length);
  const headLen = Math.ceil(available / 2);
  let tailLen = Math.floor(available / 2);
  const omitted = Math.max(0, value.length - headLen - tailLen);
  let out = `${value.slice(0, headLen)}${markerFor(omitted)}${tailLen > 0 ? value.slice(-tailLen) : ''}`;
  while ((JSON.stringify(out)?.length ?? 0) > budget && tailLen > 0) {
    tailLen -= 1;
    const nextOmitted = Math.max(0, value.length - headLen - tailLen);
    out = `${value.slice(0, headLen)}${markerFor(nextOmitted)}${tailLen > 0 ? value.slice(-tailLen) : ''}`;
  }
  if ((JSON.stringify(out)?.length ?? 0) > budget) {
    available = Math.max(0, budget - 2 - markerFor(value.length).length);
    const half = Math.max(0, Math.floor(available / 2));
    return `${value.slice(0, half)}${markerFor(value.length - half)}`;
  }
  return out;
}
