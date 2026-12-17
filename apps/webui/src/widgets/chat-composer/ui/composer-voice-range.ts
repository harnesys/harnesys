import { type Editor, Extension } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';

interface VoiceRange {
  from: number;
  to: number;
}

const VOICE_RANGE_KEY = new PluginKey<VoiceRange | null>('composer-voice-range');

export const voiceRangeExtension = Extension.create({
  name: 'composer-voice-range',
  addProseMirrorPlugins() {
    return [
      new Plugin<VoiceRange | null>({
        key: VOICE_RANGE_KEY,
        state: {
          init: () => null,
          apply(tr, value) {
            const meta: VoiceRange | null | undefined = tr.getMeta(VOICE_RANGE_KEY);
            if (meta !== undefined) {
              return meta;
            }
            if (!value || !tr.docChanged) {
              return value;
            }
            const from = tr.mapping.map(value.from, -1);
            const to = Math.max(from, tr.mapping.map(value.to, 1));
            return { from, to };
          },
        },
        props: {
          decorations(state) {
            const range = VOICE_RANGE_KEY.getState(state);
            if (!range || range.to <= range.from) {
              return null;
            }
            return DecorationSet.create(state.doc, [
              Decoration.inline(range.from, range.to, { class: 'voice-interim' }),
            ]);
          },
        },
      }),
    ];
  },
});

export function applyVoiceRangeText(editor: Editor, text: string): void {
  const { state, view } = editor;
  const current = VOICE_RANGE_KEY.getState(state);
  if (!current && text === '') {
    return;
  }
  const limit = state.doc.content.size;
  const from = Math.min(current ? current.from : state.selection.from, limit);
  const to = Math.min(Math.max(current ? current.to : state.selection.to, from), limit);
  const tr = state.tr.insertText(text, from, to);
  tr.setMeta(VOICE_RANGE_KEY, { from, to: from + text.length });
  view.dispatch(tr);
}

export function commitVoiceRange(editor: Editor): void {
  const { state, view } = editor;
  if (!VOICE_RANGE_KEY.getState(state)) {
    return;
  }
  view.dispatch(state.tr.setMeta(VOICE_RANGE_KEY, null));
}

export function cancelVoiceRange(editor: Editor): void {
  const { state, view } = editor;
  const current = VOICE_RANGE_KEY.getState(state);
  if (!current) {
    return;
  }
  const tr = state.tr.delete(current.from, current.to);
  tr.setMeta(VOICE_RANGE_KEY, null);
  view.dispatch(tr);
  view.focus();
}
