import type { JSONContent } from '@tiptap/core';
import type { ComposerPayload } from './composer-doc';

interface ComposerDraft {
  content: JSONContent;
  payload: ComposerPayload;
}
const drafts = new Map<string, ComposerDraft>();

export function readComposerDraft(key: string): ComposerDraft | null {
  return drafts.get(key) ?? null;
}

export function saveComposerDraft(
  key: string,
  content: JSONContent,
  payload: ComposerPayload,
): void {
  drafts.set(key, { content, payload });
}

export function clearComposerDraft(key: string): void {
  drafts.delete(key);
}
