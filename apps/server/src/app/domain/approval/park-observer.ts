import {
  APPROVAL_PARK_SOURCES,
  type ApprovalBudget,
  type ApprovalOption,
} from '@harnesys/contracts';
import type { FileAction, SessionEvent } from 'harnesys';
import { canonicalizePath, hostFromBrowserInput, hostFromUrlInput } from 'harnesys';
import type {
  ApprovalContext,
  ApprovalFileContext,
  ApprovalKind,
  ApprovalRequestDraft,
} from './approval.ts';

export const APPROVAL_PARK_SOURCE_SET: ReadonlySet<string> = new Set(APPROVAL_PARK_SOURCES);

export interface ObservedPark {
  runId: string;
  threadId: string;
  askId: string;
  source: string;
  prompt?: string;
  budget?: ApprovalBudget;
  tool?: ObservedParkTool;
}

export interface ObservedParkTool {
  name: string;
  input: unknown;
  toolCallId: string;
  subject?: { network?: { host: string }; file?: { path: string; action: 'read' | 'edit' } };
}

export interface ParkFileRuntime {
  host: string;
  cwd: string;
  runtime: 'host' | 'container';
}

const PERMISSION_REASON_RE = /^allow (.+)\?$/;
const INPUT_PREVIEW_CHARS = 240;
const DEFAULT_REQUESTED_PATH = '.';
const FILE_TOOL_ACTIONS: Readonly<Record<string, FileAction>> = {
  read_file: 'read',
  list_dir: 'read',
  glob: 'read',
  grep: 'read',
  write_file: 'edit',
  edit_file: 'edit',
  delete_file: 'edit',
  move_file: 'edit',
};

export function observedParks(
  threadId: string,
  runId: string,
  events: SessionEvent[],
): ObservedPark[] {
  const parks: ObservedPark[] = [];
  for (const event of events) {
    if (event.type !== 'ask' || !APPROVAL_PARK_SOURCE_SET.has(event.source)) {
      continue;
    }
    parks.push({
      runId,
      threadId,
      askId: event.askId,
      source: event.source,
      ...(event.prompt === undefined ? {} : { prompt: event.prompt }),
      ...(event.budget === undefined ? {} : { budget: event.budget }),
      ...(event.tool === undefined ? {} : { tool: event.tool }),
    });
  }
  return parks;
}

export function approvalRequestForPark(
  park: ObservedPark,
  runAgentId: string | undefined,
  fileRuntime?: ParkFileRuntime,
): ApprovalRequestDraft {
  const file = fileContextOf(park, fileRuntime);
  const networkHost = networkHostOf(park.tool);
  const kind = file ? 'file_access' : kindFor(park.source);
  const context: ApprovalContext = {
    source: park.source,
    ops: park.source === 'permission' ? permissionOpOf(park.prompt) : undefined,
    tool: toolContextOf(park.tool),
    ...(park.budget === undefined ? {} : { budget: park.budget }),
    ...(file === undefined ? {} : { file }),
    ...(networkHost === undefined ? {} : { network: { host: networkHost } }),
  };
  return {
    runId: park.runId,
    agentId: runAgentId ?? '',
    threadId: park.threadId,
    interruptId: park.askId,
    kind,
    question: park.prompt ?? park.source,
    options: optionsOf(kind),
    context,
  };
}

function optionsOf(kind: ApprovalKind): ApprovalOption[] {
  if (kind === 'file_access') {
    return ['deny', 'approve_once', 'approve', 'block_path'];
  }
  return kind === 'tool' ? ['approve', 'approve_once', 'deny'] : spendOptions(kind);
}

const COMMAND_CHARS = 4000;

function toolContextOf(
  tool: ObservedParkTool | undefined,
): { name: string; inputPreview: string; command?: string; truncated?: boolean } | undefined {
  if (!tool) {
    return undefined;
  }
  const preview = previewOf(tool.input);
  const command = shellCommandOf(tool.name, tool.input);
  return {
    name: tool.name,
    inputPreview: preview.text,
    ...(command === undefined ? {} : { command }),
    ...(preview.truncated && command === undefined ? { truncated: true } : {}),
  };
}

function shellCommandOf(name: string, input: unknown): string | undefined {
  if (name !== 'shell') {
    return undefined;
  }
  const command =
    input !== null && typeof input === 'object'
      ? (input as { command?: unknown }).command
      : undefined;
  if (typeof command !== 'string') {
    return undefined;
  }
  const trimmed = command.trim();
  if (trimmed.length === 0 || trimmed.length > COMMAND_CHARS) {
    return undefined;
  }
  return trimmed;
}

function fileContextOf(
  park: ObservedPark,
  fileRuntime: ParkFileRuntime | undefined,
): ApprovalFileContext | undefined {
  if (park.source !== 'permission' || !fileRuntime || !park.tool) {
    return undefined;
  }
  const action = FILE_TOOL_ACTIONS[park.tool.name];
  if (action === undefined) {
    return undefined;
  }
  const requestedPath = requestedPathOf(park.tool.input);
  return {
    host: fileRuntime.host,
    canonicalPath: canonicalizePath(fileRuntime.cwd, requestedPath),
    requestedPath,
    action,
    runtime: fileRuntime.runtime,
  };
}

function requestedPathOf(input: unknown): string {
  if (input !== null && typeof input === 'object') {
    for (const key of ['path', 'from']) {
      const value = (input as Record<string, unknown>)[key];
      if (typeof value === 'string' && value.length > 0) {
        return value;
      }
    }
  }
  return DEFAULT_REQUESTED_PATH;
}

function spendOptions(kind: ApprovalKind): ApprovalOption[] {
  return kind === 'spend' ? ['approve', 'close', 'deny'] : ['approve', 'deny'];
}

function kindFor(source: string): ApprovalKind {
  if (source === 'budget') {
    return 'spend';
  }
  if (source === 'interrupt') {
    return 'question';
  }
  return 'tool';
}

function networkHostOf(tool: ObservedParkTool | undefined): string | undefined {
  if (tool === undefined) {
    return undefined;
  }
  const fromSubject = tool.subject?.network?.host?.trim();
  if (fromSubject !== undefined && fromSubject.length > 0) {
    return fromSubject;
  }
  if (tool.name === 'fetch' || tool.name === 'browser_fetch') {
    return hostFromUrlInput(tool.input);
  }
  if (tool.name === 'browser') {
    return hostFromBrowserInput(tool.input);
  }
  return undefined;
}

function permissionOpOf(prompt: string | undefined): string[] {
  if (prompt === undefined) {
    return [];
  }
  const match = PERMISSION_REASON_RE.exec(prompt);
  return match?.[1] ? [match[1]] : [];
}

function previewOf(input: unknown): { text: string; truncated: boolean } {
  let text: string;
  try {
    text = JSON.stringify(input) ?? '';
  } catch {
    text = String(input);
  }
  if (text.length > INPUT_PREVIEW_CHARS) {
    return { text: `${text.slice(0, INPUT_PREVIEW_CHARS)}…`, truncated: true };
  }
  return { text, truncated: false };
}
