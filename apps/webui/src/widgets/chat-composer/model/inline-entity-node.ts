import type { Editor } from '@tiptap/core';
import { Node } from '@tiptap/core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { ReactNodeViewRenderer } from '@tiptap/react';
import { type EntityKind, isEntityKind, isValidEntityRef } from '@/shared/lib/entity-kinds';
import { entityMarkdownLink } from '@/shared/lib/entity-ref-link';
import { EntityChipView } from '../ui/entity-chip-view';
export interface InlineEntityAttrs {
  kind: EntityKind;
  ref: string;
  href: string;
  token?: string;
  context?: string;
}
export const INLINE_ENTITY_TYPE = 'inlineEntity';
export function inlineEntityText(kind: EntityKind, ref: string, href: string): string {
  if (kind === 'mention') {
    return `@${ref}`;
  }
  if (kind === 'skill' || kind === 'preview-element') {
    return ref;
  }
  if (kind === 'file') {
    if (href.length === 0) {
      return ref;
    }
    return `[${escapeLinkLabel(refBasename(ref))}](${href})`;
  }
  if (href.length === 0) {
    return ref;
  }
  return entityMarkdownLink(kind, ref, href);
}
function refBasename(ref: string): string {
  return ref.slice(ref.lastIndexOf('/') + 1);
}
function escapeLinkLabel(label: string): string {
  return label.replace(/([\\[\]])/g, '\\$1');
}
export const InlineEntityNode = Node.create<InlineEntityAttrs>({
  name: INLINE_ENTITY_TYPE,
  group: 'inline',
  inline: true,
  atom: true,
  addAttributes() {
    return {
      kind: {
        default: 'skill',
        parseHTML: (element) => element.getAttribute('data-inline-entity'),
        validate: (value): asserts value is EntityKind => {
          if (!isEntityKind(value)) {
            throw new Error(`inlineEntity: unknown entity kind ${String(value)}`);
          }
        },
        rendered: false,
      },
      ref: {
        default: '',
        parseHTML: (element) => element.getAttribute('data-entity-ref'),
        validate: (value): void => {
          if (typeof value !== 'string' || value.length === 0) {
            throw new Error('inlineEntity: invalid entity ref');
          }
        },
        rendered: false,
      },
      href: {
        default: '',
        parseHTML: (element) => element.getAttribute('data-entity-href'),
        validate: (value): void => {
          if (typeof value !== 'string') {
            throw new Error('inlineEntity: invalid entity href');
          }
        },
        rendered: false,
      },
      token: {
        default: '',
        parseHTML: (element) => element.getAttribute('data-entity-token') ?? '',
        validate: (value): void => {
          if (typeof value !== 'string') {
            throw new Error('inlineEntity: invalid entity token');
          }
        },
        rendered: false,
      },
      context: {
        default: '',
        parseHTML: (element) => element.getAttribute('data-entity-context') ?? '',
        validate: (value): void => {
          if (typeof value !== 'string') {
            throw new Error('inlineEntity: invalid entity context');
          }
        },
        rendered: false,
      },
    };
  },
  parseHTML() {
    return [{ tag: 'span[data-inline-entity]' }];
  },
  renderHTML({ node }) {
    return [
      'span',
      {
        'data-inline-entity': node.attrs.kind,
        'data-entity-ref': node.attrs.ref,
        'data-entity-href': node.attrs.href,
        'data-entity-token': node.attrs.token,
        'data-entity-context': node.attrs.context,
      },
    ];
  },
  renderText({ node }) {
    const kind = node.attrs.kind as EntityKind;
    const ref = node.attrs.ref as string;
    const href = node.attrs.href as string;
    return inlineEntityText(kind, ref, href);
  },
  addNodeView() {
    return ReactNodeViewRenderer(EntityChipView);
  },
});
export function $insertInlineEntity(editor: Editor, at: number, attrs: InlineEntityAttrs): void {
  editor.chain().focus().insertContentAt(at, { type: INLINE_ENTITY_TYPE, attrs }).run();
}
export function isInlineEntityNode(node: ProseMirrorNode): boolean {
  if (node.type.name !== INLINE_ENTITY_TYPE) {
    return false;
  }
  const kind = node.attrs.kind as EntityKind;
  const ref = node.attrs.ref as string;
  return isEntityKind(kind) && isValidEntityRef(kind, ref);
}
export function inlineEntityKind(node: ProseMirrorNode): EntityKind | null {
  if (!isInlineEntityNode(node)) {
    return null;
  }
  return node.attrs.kind as EntityKind;
}
