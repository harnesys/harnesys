import type { Editor } from '@tiptap/core';
import { fileItems } from '../model/composer-providers';
import type { FileOption } from '../model/file-source';
import type { InlineEntityAttrs } from '../model/inline-entity-node';
import { $insertInlineEntity } from '../model/inline-entity-node';

const EDITOR_CLASS = 'tiptap w-full py-3 pl-3 pr-10 text-[15px] leading-6 min-h-14 outline-none';

export const PICKER_WIDTH = 320;

export const COMPOSER_EDITOR_PROPS = {
  attributes: { class: EDITOR_CLASS, 'data-slot': 'input-group-control' },
};

export function insertInlineEntityAt(
  editor: Editor,
  position: number,
  attrs: InlineEntityAttrs,
): void {
  $insertInlineEntity(editor, position, attrs);
  editor.commands.insertContentAt(position + 1, ' ');
  editor.commands.focus();
}

export function safeFileItems(query: string, options: FileOption[] | undefined): FileOption[] {
  try {
    return fileItems(query, options ?? []);
  } catch {
    return [];
  }
}
