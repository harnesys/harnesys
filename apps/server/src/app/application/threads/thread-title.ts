import {
  parseThreadEventText,
  parseTriggerTaskText,
  stripHiddenPrompts,
} from '@harnesys/studio-shared';
import type { ThreadRecord } from '../../domain/thread/thread.ts';
import type { ThreadRepositoryPort } from '../../domain/thread/thread-repository.port.ts';
import { DEFAULT_THREAD_TITLE } from './thread.helpers.ts';

export async function applyDerivedThreadTitle(input: {
  threads: ThreadRepositoryPort;
  orgId: string;
  thread: { id: string; kind: string; title: string };
  text: string | undefined;
}): Promise<ThreadRecord | null> {
  if (input.thread.kind !== 'chat' || input.thread.title !== DEFAULT_THREAD_TITLE) {
    return null;
  }
  const next = deriveThreadTitle(titleSourceOf(input.text ?? ''));
  if (!next) {
    return null;
  }
  return await input.threads.updateTitle(input.orgId, input.thread.id, next);
}

function deriveThreadTitle(text: string, maxChars = 48): string | undefined {
  const trimmed = plainTitleText(text).trim().replace(/\s+/g, ' ');
  if (!trimmed) {
    return undefined;
  }
  if (trimmed.length <= maxChars) {
    return trimmed;
  }
  return `${trimmed.slice(0, maxChars - 1).trimEnd()}...`;
}

function titleSourceOf(text: string): string {
  const visible = stripHiddenPrompts(text);
  const event = parseThreadEventText(visible);
  if (event !== null) {
    return event.title || event.badge || visible;
  }
  const trigger = parseTriggerTaskText(visible);
  if (trigger === null) {
    return visible;
  }
  return trigger.title || trigger.label || visible;
}

interface MarkdownLink {
  label: string;
  end: number;
}

function plainTitleText(text: string): string {
  let out = '';
  let index = 0;
  while (index < text.length) {
    const image = text[index] === '!' && text[index + 1] === '[';
    const open = image ? index + 1 : index;
    if (text[open] === '[') {
      const link = readMarkdownLink(text, open);
      if (link !== null) {
        out += link.label;
        index = link.end;
        continue;
      }
    }
    out += text[index];
    index += 1;
  }
  return out;
}

function readMarkdownLink(text: string, open: number): MarkdownLink | null {
  let index = open + 1;
  let label = '';
  while (index < text.length) {
    const char = text[index];
    if (char === '\\' && index + 1 < text.length) {
      label += text[index + 1];
      index += 2;
      continue;
    }
    if (char === '\n' || char === '[') {
      return null;
    }
    if (char === ']' && text[index + 1] === '(') {
      const close = text.indexOf(')', index + 2);
      return close === -1 ? null : { label, end: close + 1 };
    }
    label += char;
    index += 1;
  }
  return null;
}
