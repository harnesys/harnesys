import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { inlineEntityKind, inlineEntityText, isInlineEntityNode } from './inline-entity-node';
export interface ComposerPayload {
  text: string;
  skills: string[];
  attachments: string[];
  mentionedActorIds: string[];
}
function appendInlineEntity(
  child: ProseMirrorNode,
  text: string,
  skills: string[],
  attachments: string[],
  mentionedActorIds: string[],
): string {
  const kind = inlineEntityKind(child);
  const ref = child.attrs.ref as string;
  const href = child.attrs.href as string;
  if (!kind) {
    return text;
  }
  if (
    kind === 'mention' &&
    href.length > 0 &&
    mentionedActorIds.length < 20 &&
    !mentionedActorIds.includes(href)
  ) {
    mentionedActorIds.push(href);
  }
  if (kind === 'skill') {
    if (!skills.includes(ref)) {
      skills.push(ref);
    }
    return text;
  }
  if (kind === 'file') {
    const token = (child.attrs.token as string | undefined) ?? '';
    if (token.length > 0 && !attachments.includes(token)) {
      attachments.push(token);
    }
  }
  const gap = text.length > 0 && !text.endsWith(' ') ? ' ' : '';
  return `${text}${gap}${inlineEntityText(kind, ref, href)} `;
}
function appendInlineChild(
  child: ProseMirrorNode,
  text: string,
  skills: string[],
  attachments: string[],
  mentionedActorIds: string[],
): string {
  if (child.isText) {
    return text + (child.text ?? '');
  }
  if (child.type.name === 'hardBreak') {
    return `${text}\n`;
  }
  if (isInlineEntityNode(child)) {
    return appendInlineEntity(child, text, skills, attachments, mentionedActorIds);
  }
  return text;
}
export function serializeComposerDoc(doc: ProseMirrorNode): ComposerPayload {
  const skills: string[] = [];
  const attachments: string[] = [];
  const mentionedActorIds: string[] = [];
  const blocks: string[] = [];
  doc.forEach((block) => {
    let text = '';
    block.forEach((child) => {
      text = appendInlineChild(child, text, skills, attachments, mentionedActorIds);
    });
    blocks.push(text);
  });
  const text = blocks.join('\n').replace(/ {2,}/g, ' ').trim();
  return { text, skills, attachments, mentionedActorIds };
}
