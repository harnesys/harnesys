import type { SessionEvent } from '@harnesys/studio-shared';
export interface ToolCaption {
  title: string;
  hint: string;
  kind: 'terminal' | 'file' | 'search' | 'globe' | 'pencil' | 'question' | 'agent';
}
interface CaptionSpec {
  kind: ToolCaptionKind;
  title: string;
  fields?: string[];
  transform?: 'basename' | 'ms';
  batch?: { field: string; unit: string };
}

type ToolCaptionKind =
  | 'terminal'
  | 'file'
  | 'search'
  | 'globe'
  | 'pencil'
  | 'question'
  | 'agent';

const CAPTION_SPECS: Record<string, CaptionSpec> = {
  shell: { kind: 'terminal', title: 'Shell', fields: ['command'] },
  terminal: {
    kind: 'terminal',
    title: 'Terminal',
    fields: ['action', 'session', 'name', 'command'],
  },
  port_forward: { kind: 'terminal', title: 'Port Forward', fields: ['mode', 'spec'] },
  remote_copy: { kind: 'terminal', title: 'Remote Copy', fields: ['direction', 'local_path'] },
  read_file: { kind: 'file', title: 'Read File', fields: ['path'], transform: 'basename' },
  write_file: { kind: 'pencil', title: 'Write File', fields: ['path'], transform: 'basename' },
  edit_file: { kind: 'pencil', title: 'Edit File', fields: ['path'], transform: 'basename' },
  delete_file: { kind: 'pencil', title: 'Delete File', fields: ['path', 'pattern'] },
  move_file: { kind: 'pencil', title: 'Move File', fields: ['from', 'to'] },
  list_dir: { kind: 'file', title: 'List Dir', fields: ['path'] },
  glob: { kind: 'search', title: 'Glob', fields: ['pattern'] },
  grep: { kind: 'search', title: 'Grep', fields: ['pattern'] },
  http: { kind: 'globe', title: 'Fetch', fields: ['url'] },
  fetch: { kind: 'globe', title: 'Fetch', fields: ['url'] },
  ask_user: { kind: 'question', title: 'Question', fields: ['prompt'] },
  agents_spawn: { kind: 'agent', title: 'Agents Spawn' },
  agents_spawn_legacy: { kind: 'agent', title: 'Agents Spawn Legacy' },
  load_skill: { kind: 'file', title: 'Skill', fields: ['name'] },
  wait: { kind: 'question', title: 'Wait', fields: ['delayMs'], transform: 'ms' },
  threads: { kind: 'search', title: 'Threads', fields: ['action', 'threadId'] },
  threads_history: { kind: 'search', title: 'Thread History', fields: ['threadId', 'beforeSeq'] },
  threads_search: { kind: 'search', title: 'Thread Search', fields: ['query'] },
  threads_wake: { kind: 'pencil', title: 'Thread Wake', fields: ['threadId'] },
  threads_manage: { kind: 'pencil', title: 'Thread Manage', fields: ['action', 'threadId'] },
  threads_member: { kind: 'pencil', title: 'Thread Member', fields: ['action', 'threadId'] },
  plan: {
    kind: 'pencil',
    title: 'Plan',
    fields: ['overview', 'itemId', 'status'],
    batch: { field: 'items', unit: 'item' },
  },
  memory_read: { kind: 'search', title: 'Memory Read', fields: ['query', 'key', 'id'] },
  memory_write: {
    kind: 'pencil',
    title: 'Memory Write',
    fields: ['text', 'id', 'key'],
    batch: { field: 'facts', unit: 'fact' },
  },
  'memory_read:search': { kind: 'search', title: 'Memory Search', fields: ['query'] },
  'memory_read:get': { kind: 'search', title: 'Memory Read', fields: ['key', 'id'] },
  'memory_read:list': { kind: 'search', title: 'Memory List' },
  'memory_write:write': {
    kind: 'pencil',
    title: 'Memory Write',
    fields: ['text'],
    batch: { field: 'facts', unit: 'fact' },
  },
  'memory_write:update': {
    kind: 'pencil',
    title: 'Memory Update',
    fields: ['id', 'key'],
    batch: { field: 'updates', unit: 'update' },
  },
  'memory_write:merge': {
    kind: 'pencil',
    title: 'Memory Merge',
    fields: ['key'],
    batch: { field: 'ids', unit: 'id' },
  },
  'memory_write:delete': {
    kind: 'pencil',
    title: 'Memory Delete',
    fields: ['id', 'key'],
    batch: { field: 'ids', unit: 'id' },
  },
  pin: { kind: 'pencil', title: 'Pin', fields: ['key'], batch: { field: 'pins', unit: 'pin' } },
  'pin:set': {
    kind: 'pencil',
    title: 'Pin Set',
    fields: ['key'],
    batch: { field: 'pins', unit: 'pin' },
  },
  'pin:remove': {
    kind: 'pencil',
    title: 'Pin Remove',
    fields: ['key'],
    batch: { field: 'keys', unit: 'key' },
  },
  'pin:list': { kind: 'search', title: 'Pin List' },
};

export function toolCaption(
  call: SessionEvent & {
    type: 'tool';
  },
  result?: SessionEvent & {
    type: 'tool';
  },
): ToolCaption {
  const name = call.name;
  const inputStr = toolInput(call);
  const outputStr = result ? toolOutput(result) : '';
  if (name === 'map') {
    return mapCaption(inputStr, outputStr);
  }
  const action = actionOf(inputStr);
  const spec =
    (action === undefined ? undefined : CAPTION_SPECS[`${name}:${action}`]) ?? CAPTION_SPECS[name];
  if (!spec) {
    return { kind: 'file', title: humanizeToolName(name), hint: firstLine(inputStr, outputStr) };
  }
  return { kind: spec.kind, title: spec.title, hint: captionHint(spec, inputStr, outputStr) };
}

function actionOf(inputStr: string): string | undefined {
  try {
    const parsed: unknown = JSON.parse(inputStr);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return undefined;
    }
    const action = (parsed as Record<string, unknown>).action;
    return typeof action === 'string' ? action : undefined;
  } catch {
    return undefined;
  }
}

function mapCaption(inputStr: string, outputStr: string): ToolCaption {
  const count = mapItemCount(inputStr, outputStr);
  return {
    kind: 'search',
    title: 'Map',
    hint:
      count !== undefined
        ? `${count} item${count === 1 ? '' : 's'}`
        : firstLine(inputStr, outputStr),
  };
}

function captionHint(spec: CaptionSpec, inputStr: string, outputStr: string): string {
  if (spec.batch) {
    const count = batchEntries(inputStr, spec.batch.field);
    if (count !== undefined) {
      return `${count} ${count === 1 ? spec.batch.unit : `${spec.batch.unit}s`}`;
    }
  }
  const fields = fieldsOf(inputStr || outputStr);
  const raw = firstField(fields, spec.fields);
  if (spec.transform === 'basename') {
    return baseName(raw ?? firstLine(inputStr, outputStr));
  }
  if (spec.transform === 'ms') {
    return raw ? `${raw}ms` : firstLine(inputStr, outputStr);
  }
  return raw ?? firstLine(inputStr, outputStr);
}

function batchEntries(inputStr: string, field: string): number | undefined {
  if (!inputStr) {
    return undefined;
  }
  try {
    const parsed: unknown = JSON.parse(inputStr);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return undefined;
    }
    const value = (parsed as Record<string, unknown>)[field];
    return Array.isArray(value) ? value.length : undefined;
  } catch {
    return undefined;
  }
}

function firstField(
  fields: Record<string, string>,
  keys: string[] | undefined,
): string | undefined {
  for (const key of keys ?? []) {
    const value = fields[key];
    if (value !== undefined) {
      return value;
    }
  }
  return undefined;
}
function toolInput(
  call: SessionEvent & {
    type: 'tool';
  },
): string {
  const input = call.input;
  if (input != null) {
    return typeof input === 'string' ? input : JSON.stringify(input);
  }
  const delta = (
    call as {
      delta?: string;
    }
  ).delta;
  if (typeof delta === 'string' && delta) {
    return delta;
  }
  return '';
}
function toolOutput(
  result: SessionEvent & {
    type: 'tool';
  },
): string {
  const output = result.output;
  if (output == null) {
    return '';
  }
  return typeof output === 'string' ? output : JSON.stringify(output);
}
function fieldsOf(raw: string): Record<string, string> {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {};
    }
    const out: Record<string, string> = {};
    for (const [key, value] of Object.entries(parsed)) {
      if (typeof value === 'string' || typeof value === 'number') {
        out[key] = String(value);
      }
    }
    if (Object.keys(out).length > 0) {
      return out;
    }
  } catch {}
  const out: Record<string, string> = {};
  for (const key of ['path', 'pattern', 'command', 'url']) {
    const re = new RegExp(`"${key}"\\s*:\\s*"([^"]*)"`);
    const m = raw.match(re);
    if (m?.[1]) {
      out[key] = m[1];
    }
  }
  return out;
}
function mapItemCount(inputStr: string, outputStr: string): number | undefined {
  for (const raw of [outputStr, inputStr]) {
    if (!raw) {
      continue;
    }
    try {
      const parsed: unknown = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        continue;
      }
      const rec = parsed as Record<string, unknown>;
      if (typeof rec.count === 'number' && Number.isFinite(rec.count)) {
        return rec.count;
      }
      if (Array.isArray(rec.items)) {
        return rec.items.length;
      }
    } catch {}
  }
  return undefined;
}
function firstLine(input: string, output: string): string {
  const source = input || output;
  const line = source.split('\n')[0] ?? '';
  return line.length > 80 ? `${line.slice(0, 80)}…` : line;
}
function baseName(path: string): string {
  const parts = path.split('/').filter(Boolean);
  return parts.at(-1) ?? path;
}
function humanizeToolName(name: string): string {
  const words = name
    .split(/[_-]+/)
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1));
  return words.length > 0 ? words.join(' ') : name;
}
