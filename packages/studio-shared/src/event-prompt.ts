import {
  escapePromptAttr,
  escapePromptSection,
  type PromptField,
  promptAttrsOf,
  promptFieldsOf,
  unescapePromptSection,
} from './prompt-xml.ts';

export type ThreadEventField = PromptField;

export type ThreadEventKind =
  | 'issue'
  | 'trigger'
  | 'background'
  | 'schedule'
  | 'webhook'
  | 'approval'
  | 'skill_update'
  | 'workflow';

export const THREAD_EVENT_KINDS: readonly ThreadEventKind[] = [
  'issue',
  'trigger',
  'background',
  'schedule',
  'webhook',
  'approval',
  'skill_update',
  'workflow',
];

export interface ThreadEventNote {
  kind: 'output' | 'failure';
  text: string;
}

export interface ThreadEventInput {
  kind: ThreadEventKind;
  source?: string;
  code?: string;
  status?: string;
  badge?: string;
  at?: string;
  title?: string;
  fields?: readonly ThreadEventField[];
  body?: string;
  instructions?: string;
  notes?: readonly ThreadEventNote[];
}

export interface ThreadEventView {
  kind: ThreadEventKind;
  source: string;
  code: string;
  status: string;
  badge: string;
  at: string;
  title: string;
  fields: ThreadEventField[];
  body: string;
  instructions: string;
  notes: ThreadEventNote[];
}

const EVENT_BLOCK = /^\s*<event\b([^>]*)>([\s\S]*?)<\/event>\s*$/;
const NOTE_RE = /<note\b([^>]*)>([\s\S]*?)<\/note>/g;

export function threadEventText(input: ThreadEventInput): string {
  const attrs = [
    `kind="${input.kind}"`,
    ...optionalAttr('source', input.source),
    ...optionalAttr('code', input.code),
    ...optionalAttr('status', input.status),
    ...optionalAttr('badge', input.badge),
    ...optionalAttr('at', input.at),
  ];
  const lines = [`<event ${attrs.join(' ')}>`];
  const title = (input.title ?? '').trim();
  if (title) {
    lines.push(`<title>${escapePromptSection(title)}</title>`);
  }
  for (const field of input.fields ?? []) {
    if (!field.label.trim() || !field.value.trim()) {
      continue;
    }
    const href = field.href ? ` href="${escapePromptAttr(field.href)}"` : '';
    lines.push(
      `<field label="${escapePromptAttr(field.label)}"${href}>${escapePromptAttr(field.value)}</field>`,
    );
  }
  pushSection(lines, 'body', input.body);
  pushSection(lines, 'instructions', input.instructions);
  for (const note of input.notes ?? []) {
    const text = note.text.trim();
    if (text) {
      lines.push(`<note kind="${note.kind}">\n${escapePromptSection(text)}\n</note>`);
    }
  }
  lines.push('</event>');
  return lines.join('\n');
}

export function parseThreadEventText(text: string): ThreadEventView | null {
  const block = text.match(EVENT_BLOCK);
  if (!block) {
    return null;
  }
  const attrs = promptAttrsOf(block[1] ?? '');
  const kind = THREAD_EVENT_KINDS.find((item) => item === attrs.kind);
  if (kind === undefined) {
    return null;
  }
  const inner = block[2] ?? '';
  return {
    kind,
    source: attrs.source ?? '',
    code: attrs.code ?? '',
    status: attrs.status ?? '',
    badge: attrs.badge ?? '',
    at: attrs.at ?? '',
    title: sectionOf(inner, 'title'),
    fields: promptFieldsOf(inner),
    body: sectionOf(inner, 'body'),
    instructions: sectionOf(inner, 'instructions'),
    notes: notesOf(inner),
  };
}

function optionalAttr(name: string, value: string | undefined): string[] {
  const trimmed = (value ?? '').trim();
  return trimmed ? [`${name}="${escapePromptAttr(trimmed)}"`] : [];
}

function pushSection(lines: string[], tag: string, value: string | undefined): void {
  const trimmed = (value ?? '').trim();
  if (trimmed) {
    lines.push(`<${tag}>\n${escapePromptSection(trimmed)}\n</${tag}>`);
  }
}

function sectionOf(inner: string, tag: string): string {
  const match = inner.match(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`));
  return match ? unescapePromptSection(match[1] ?? '').trim() : '';
}

function notesOf(inner: string): ThreadEventNote[] {
  const notes: ThreadEventNote[] = [];
  for (const match of inner.matchAll(NOTE_RE)) {
    const kind = promptAttrsOf(match[1] ?? '').kind;
    const text = unescapePromptSection(match[2] ?? '').trim();
    if (!text) {
      continue;
    }
    notes.push({ kind: kind === 'failure' ? 'failure' : 'output', text });
  }
  return notes;
}
