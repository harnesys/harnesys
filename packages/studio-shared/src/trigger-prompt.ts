import type { ThreadEventNote } from './event-prompt.ts';
import type { PromptField } from './prompt-xml.ts';
import { promptAttrsOf, promptFieldsOf, promptInnerTag, unescapePromptXml } from './prompt-xml.ts';

export const TRIGGER_HUMAN_ORIGIN = 'trigger';

export type TriggerTaskField = PromptField;

export type TriggerTaskNote = ThreadEventNote;

export interface TriggerTaskView {
  addonId: string;
  triggerId: string;
  label: string;
  title: string;
  body: string;
  fields: TriggerTaskField[];
  instructions: string;
  notes: TriggerTaskNote[];
}

const TRIGGER_BLOCK = /^\s*<trigger\b([^>]*)>([\s\S]*?)<\/trigger>([\s\S]*)$/;
const NOTE_RE = /<(pre-run-output|pre-run-failure)>([\s\S]*?)<\/\1>/g;

export function parseTriggerTaskText(text: string): TriggerTaskView | null {
  const block = text.match(TRIGGER_BLOCK);
  if (!block) {
    return null;
  }
  const attrs = promptAttrsOf(block[1] ?? '');
  const inner = block[2] ?? '';
  return {
    addonId: attrs.addon ?? '',
    triggerId: attrs.trigger ?? '',
    label: attrs.label ?? '',
    title: innerTagOrLabel(inner, attrs),
    body: promptInnerTag(inner, 'body'),
    fields: promptFieldsOf(inner),
    instructions: promptInnerTag(inner, 'instructions'),
    notes: notesOf(block[3] ?? ''),
  };
}

function innerTagOrLabel(inner: string, attrs: Record<string, string>): string {
  return promptInnerTag(inner, 'title') || attrs.label || attrs.trigger || 'Trigger';
}

function notesOf(rest: string): TriggerTaskNote[] {
  const notes: TriggerTaskNote[] = [];
  for (const match of rest.matchAll(NOTE_RE)) {
    const text = unescapePromptXml(match[2] ?? '').trim();
    if (text.length === 0) {
      continue;
    }
    notes.push({ kind: match[1] === 'pre-run-failure' ? 'failure' : 'output', text });
  }
  return notes;
}
