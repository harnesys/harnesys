import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { attachmentPlaceholder } from '@/shared/lib/thread-attachment-link';
import { inlineEntityKind, inlineEntityText, isInlineEntityNode } from './inline-entity-node';
export interface ComposerPayload {
  text: string;
  skills: string[];
  attachments: string[];
  mentionedActorIds: string[];
}
interface SerializeState {
  skills: string[];
  attachments: string[];
  mentionedActorIds: string[];
  previewContexts: string[];
}
function appendInlineEntity(child: ProseMirrorNode, text: string, state: SerializeState): string {
  const kind = inlineEntityKind(child);
  const ref = child.attrs.ref as string;
  const href = child.attrs.href as string;
  if (!kind) {
    return text;
  }
  if (kind === 'preview-element') {
    const context = (child.attrs.context as string | undefined) ?? '';
    if (context.length > 0) {
      state.previewContexts.push(context);
    }
  }
  if (
    kind === 'mention' &&
    href.length > 0 &&
    state.mentionedActorIds.length < 20 &&
    !state.mentionedActorIds.includes(href)
  ) {
    state.mentionedActorIds.push(href);
  }
  if (kind === 'skill') {
    if (!state.skills.includes(ref)) {
      state.skills.push(ref);
    }
    return text;
  }
  if (kind === 'file') {
    const token = (child.attrs.token as string | undefined) ?? '';
    if (token.length > 0) {
      if (!state.attachments.includes(token)) {
        state.attachments.push(token);
      }
      const gap = text.length > 0 && !text.endsWith(' ') ? ' ' : '';
      return `${text}${gap}${attachmentPlaceholder(token, ref)} `;
    }
  }
  const gap = text.length > 0 && !text.endsWith(' ') ? ' ' : '';
  return `${text}${gap}${inlineEntityText(kind, ref, href)} `;
}
function appendInlineChild(child: ProseMirrorNode, text: string, state: SerializeState): string {
  if (child.isText) {
    return text + (child.text ?? '');
  }
  if (child.type.name === 'hardBreak') {
    return `${text}\n`;
  }
  if (isInlineEntityNode(child)) {
    return appendInlineEntity(child, text, state);
  }
  return text;
}
export function serializeComposerDoc(doc: ProseMirrorNode): ComposerPayload {
  const state: SerializeState = {
    skills: [],
    attachments: [],
    mentionedActorIds: [],
    previewContexts: [],
  };
  const blocks: string[] = [];
  doc.forEach((block) => {
    let text = '';
    block.forEach((child) => {
      text = appendInlineChild(child, text, state);
    });
    blocks.push(text);
  });
  const base = blocks.join('\n').replace(/ {2,}/g, ' ').trim();
  const contextBlocks = state.previewContexts.map(
    (context) => `<preview-element>\n${context}\n</preview-element>`,
  );
  let text = base;
  if (contextBlocks.length > 0) {
    const appended = contextBlocks.join('\n\n');
    text = base.length > 0 ? `${base}\n\n${appended}` : appended;
  }
  return {
    text,
    skills: state.skills,
    attachments: state.attachments,
    mentionedActorIds: state.mentionedActorIds,
  };
}
