// biome-ignore-all lint/style/noExcessiveLinesPerFile: tiptap editor extensions and handle wiring stay together here
import './composer-editor.css';
import { type Editor, Extension } from '@tiptap/core';
import { Document } from '@tiptap/extension-document';
import { HardBreak } from '@tiptap/extension-hard-break';
import { Paragraph } from '@tiptap/extension-paragraph';
import { Text } from '@tiptap/extension-text';
import { Placeholder, UndoRedo } from '@tiptap/extensions';
import { Plugin } from '@tiptap/pm/state';
import { EditorContent, useEditor } from '@tiptap/react';
import {
  forwardRef,
  type ReactNode,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import {
  openCreateSkillDialog,
  openSkillEditorDialog,
} from '@/features/manage-org-skills/model/open-skill-editor';
import { openPromptEditor } from '@/features/manage-prompts';
import { getActiveOrgId } from '@/shared/api/active-org';
import { isValidEntityRef } from '@/shared/lib/entity-kinds';
import { type DraggedEntity, parseEntityRefDrag } from '@/shared/lib/entity-ref-drag';
import { parseFileRefDrag } from '@/shared/lib/file-ref-drag';
import { type ComposerPayload, serializeComposerDoc } from '../model/composer-doc';
import { clearComposerDraft, readComposerDraft, saveComposerDraft } from '../model/composer-drafts';
import type { FileOption } from '../model/file-source';
import { InlineEntityNode } from '../model/inline-entity-node';
import { filterMentions, type MentionOption } from '../model/mention-source';
import {
  type PromptPickerOption,
  type PromptPickerScope,
  useComposerPromptOptions,
} from '../model/prompt-picker-source';
import {
  type SkillOption,
  useComposerOrgSkillOptions,
  useComposerSkillOptions,
} from '../model/skill-source';
import type { SlashCommand } from '../model/slash-commands';
import {
  COMPOSER_EDITOR_PROPS,
  insertInlineEntityAt,
  PICKER_WIDTH,
  safeFileItems,
} from './composer-editor-helpers';
import {
  applyVoiceRangeText,
  cancelVoiceRange,
  commitVoiceRange,
  voiceRangeExtension,
} from './composer-voice-range';
import {
  createFileSuggestion,
  exitFileSuggestion,
  type FileChipInput,
  fileSuggestionKey,
  insertFileChips,
} from './file-suggestion-menu';
import {
  createMentionInputRule,
  createMentionSuggestion,
  exitMentionSuggestion,
  mentionSuggestionKey,
} from './mention-suggestion-menu';
import { type PickerAnchor, PromptPicker } from './picker-menu';
import { SkillPicker } from './skill-picker';
import { createSlashSuggestion, exitSlashSuggestion, slashSuggestionKey } from './suggestion-menu';

interface PickerTarget {
  mode: 'skill' | 'prompt' | 'improve-skill';
  anchor: PickerAnchor;
}
function pickerAnchorAt(editor: Editor, at: number): PickerAnchor {
  const box = editor.view.coordsAtPos(at);
  return {
    left: Math.max(8, Math.min(box.left, window.innerWidth - PICKER_WIDTH - 8)),
    bottom: Math.max(8, window.innerHeight - box.top + 8),
  };
}
export interface ComposerEditorHandle {
  getPayload(): ComposerPayload;
  clear(): void;
  focus(): void;
  insertFileMention(ref: string, href?: string, token?: string): void;
  insertEntity(entity: DraggedEntity, at?: number | null): void;
  insertPreviewElement(label: string, context: string, href?: string): void;
  insertPlainText(text: string, at?: number | null): void;
  insertSkills(skills: readonly string[]): void;
  replacePlainText(text: string): void;
  setVoiceText(text: string): void;
  commitVoiceText(): void;
  cancelVoiceText(): void;
  posAtPoint(x: number, y: number): number | null;
  insertFileLinks(links: FileChipInput[], at?: number | null): void;
  openPromptPicker(anchor?: PickerAnchor | null): void;
  openSkillPicker(anchor?: PickerAnchor | null): void;
}
export interface ComposerEditorProps {
  draftKey: string;
  placeholder: string;
  disabled: boolean;
  readOnly?: boolean;
  fileOptions: FileOption[];
  mentionOptions: MentionOption[];
  onChange(payload: ComposerPayload): void;
  onSubmit(): void;
  onSlashCommand(command: SlashCommand): void;
  onImproveSkill?(skillName: string): void;
  onCreateSkillWithAgent?(): void;
  promptScope?: PromptPickerScope | null;
  shouldConsumePaste(data: DataTransfer): boolean;
  cornerAction?: ReactNode;
}
export const ComposerEditor = forwardRef<ComposerEditorHandle, ComposerEditorProps>(
  function ComposerEditor(props, ref) {
    const latest = useRef(props);
    latest.current = props;
    const placeholderRef = useRef(props.placeholder);
    const [picker, setPicker] = useState<PickerTarget | null>(null);
    const pickerAt = useRef(0);
    const pickerToken = useRef('');
    const skills = useComposerSkillOptions();
    const orgSkills = useComposerOrgSkillOptions();
    const prompts = useComposerPromptOptions({
      orgId: props.promptScope?.orgId ?? '',
      ...(props.promptScope?.agentId ? { agentId: props.promptScope.agentId } : {}),
      enabled: picker?.mode === 'prompt',
    });
    const closePicker = useCallback(() => setPicker(null), []);
    const extensions = useMemo(() => {
      const submitKeymap = Extension.create({
        name: 'composer-submit-keymap',
        priority: 200,
        addProseMirrorPlugins() {
          return [
            new Plugin({
              props: {
                handleKeyDown(view, event) {
                  if (
                    event.key !== 'Enter' ||
                    event.isComposing ||
                    event.defaultPrevented ||
                    latest.current.disabled
                  ) {
                    return false;
                  }
                  if (event.shiftKey) {
                    return false;
                  }
                  if (
                    slashSuggestionKey.getState(view.state)?.active ||
                    fileSuggestionKey.getState(view.state)?.active ||
                    mentionSuggestionKey.getState(view.state)?.active
                  ) {
                    return false;
                  }
                  latest.current.onSubmit();
                  return true;
                },
                handlePaste(_view, event) {
                  return event.clipboardData
                    ? latest.current.shouldConsumePaste(event.clipboardData)
                    : false;
                },
                handleDrop(_view, event) {
                  const data = event.dataTransfer;
                  if (!data) {
                    return false;
                  }
                  if (data.types.includes('Files')) {
                    return true;
                  }
                  if (parseFileRefDrag(data) || parseEntityRefDrag(data)) {
                    event.preventDefault();
                    return true;
                  }
                  return false;
                },
              },
            }),
          ];
        },
      });
      return [
        Document,
        Paragraph,
        Text,
        HardBreak,
        InlineEntityNode,
        UndoRedo,
        Placeholder.configure({
          placeholder: () => placeholderRef.current,
          showOnlyWhenEditable: false,
        }),
        submitKeymap,
        createSlashSuggestion({
          isDisabled: () => latest.current.disabled,
          onExecute: (command) => latest.current.onSlashCommand(command),
          onPicker: (_command, at, editor, consumed) => {
            pickerAt.current = at;
            pickerToken.current = consumed;
            setPicker({ mode: 'skill', anchor: pickerAnchorAt(editor, at) });
          },
          onPromptPicker: (_command, at, editor, consumed) => {
            pickerAt.current = at;
            pickerToken.current = consumed;
            setPicker({ mode: 'prompt', anchor: pickerAnchorAt(editor, at) });
          },
          onSkillImprovePicker: (_command, at, editor, consumed) => {
            pickerAt.current = at;
            pickerToken.current = consumed;
            setPicker({ mode: 'improve-skill', anchor: pickerAnchorAt(editor, at) });
          },
        }),
        createFileSuggestion({
          isDisabled: () => latest.current.disabled,
          getItems: (query) => safeFileItems(query, latest.current.fileOptions),
        }),
        createMentionSuggestion({
          isDisabled: () => latest.current.disabled,
          getItems: (query) => filterMentions(query, latest.current.mentionOptions),
        }),
        createMentionInputRule({
          isDisabled: () => latest.current.disabled,
          findOption: (handle) =>
            latest.current.mentionOptions.find(
              (option) => option.handle.toLowerCase() === handle.toLowerCase(),
            ),
        }),
        voiceRangeExtension,
      ];
    }, []);
    const editor = useEditor({
      extensions,
      editable: !props.disabled && !props.readOnly,
      content: readComposerDraft(props.draftKey)?.content ?? undefined,
      editorProps: COMPOSER_EDITOR_PROPS,
      onBlur: () => closePicker(),
      onUpdate: ({ editor }) => {
        const payload = serializeComposerDoc(editor.state.doc);
        if (editor.isEmpty) {
          clearComposerDraft(latest.current.draftKey);
        } else {
          saveComposerDraft(latest.current.draftKey, editor.getJSON(), payload);
        }
        latest.current.onChange(payload);
      },
    });
    useEffect(() => {
      editor.setEditable(!props.disabled && !props.readOnly);
      if (props.disabled || props.readOnly) {
        exitSlashSuggestion(editor.view);
        exitFileSuggestion(editor.view);
        exitMentionSuggestion(editor.view);
        closePicker();
      }
    }, [props.disabled, props.readOnly, editor, closePicker]);
    useEffect(() => {
      placeholderRef.current = props.placeholder;
      editor.view.dispatch(editor.state.tr);
    }, [props.placeholder, editor]);
    const pickSkill = useCallback(
      (option: SkillOption) => {
        insertInlineEntityAt(editor, pickerAt.current, {
          kind: 'skill',
          ref: option.name,
          href: '',
        });
        closePicker();
      },
      [editor, closePicker],
    );
    const createSkill = useCallback(() => {
      closePicker();
      const orgId = latest.current.promptScope?.orgId ?? getActiveOrgId();
      if (!orgId) {
        return;
      }
      void openCreateSkillDialog(orgId);
    }, [closePicker]);
    const createSkillWithAgent = useCallback(() => {
      closePicker();
      latest.current.onCreateSkillWithAgent?.();
    }, [closePicker]);
    const editSkill = useCallback(
      (option: SkillOption) => {
        closePicker();
        const orgId = latest.current.promptScope?.orgId ?? getActiveOrgId();
        if (!orgId) {
          return;
        }
        void openSkillEditorDialog(orgId, option.name);
      },
      [closePicker],
    );
    const pickImproveSkill = useCallback(
      (option: SkillOption) => {
        closePicker();
        latest.current.onImproveSkill?.(option.name);
      },
      [closePicker],
    );
    const escPicker = useCallback(() => {
      const token = pickerToken.current;
      if (token) {
        editor.chain().focus().insertContentAt(pickerAt.current, token).run();
      }
      closePicker();
    }, [editor, closePicker]);
    const insertFileMention = useCallback(
      (mentionRef: string, href?: string, token?: string) => {
        if (latest.current.disabled || !isValidEntityRef('file', mentionRef)) {
          return;
        }
        insertFileChips(editor, editor.state.selection.from, [{ ref: mentionRef, href, token }]);
      },
      [editor],
    );
    const insertEntity = useCallback(
      (entity: DraggedEntity, at?: number | null) => {
        if (latest.current.disabled || !isValidEntityRef(entity.kind, entity.name)) {
          return;
        }
        const position = at ?? editor.state.selection.from;
        insertInlineEntityAt(editor, position, {
          kind: entity.kind,
          ref: entity.name,
          href: entity.id,
        });
      },
      [editor],
    );
    const insertPreviewElement = useCallback(
      (label: string, context: string, href?: string) => {
        const empty = label.trim().length === 0 || context.trim().length === 0;
        if (latest.current.disabled || empty || !isValidEntityRef('preview-element', label)) {
          return;
        }
        const position = editor.state.selection.from;
        insertInlineEntityAt(editor, position, {
          kind: 'preview-element',
          ref: label,
          href: href ?? '',
          context,
        });
      },
      [editor],
    );
    const posAtPoint = useCallback(
      (x: number, y: number): number | null => {
        const coords = editor.view.posAtCoords({ left: x, top: y });
        return coords ? coords.pos : null;
      },
      [editor],
    );
    const insertFileLinks = useCallback(
      (links: FileChipInput[], at?: number | null) => {
        if (latest.current.disabled || links.length === 0) {
          return;
        }
        insertFileChips(editor, at ?? editor.state.selection.from, links);
      },
      [editor],
    );
    const insertPlainText = useCallback(
      (text: string, at?: number | null) => {
        if (at !== undefined && at !== null) {
          editor.chain().focus().insertContentAt(at, text).run();
        } else {
          editor.chain().focus().insertContent(text).run();
        }
      },
      [editor],
    );
    const replacePlainText = useCallback(
      (text: string) => {
        const content = text
          .split('\n')
          .map((line) =>
            line.length > 0
              ? { type: 'paragraph', content: [{ type: 'text', text: line }] }
              : { type: 'paragraph' },
          );
        editor.commands.setContent({ type: 'doc', content });
      },
      [editor],
    );
    const insertSkills = useCallback(
      (skills: readonly string[]) => {
        if (latest.current.disabled || skills.length === 0) {
          return;
        }
        const existing = new Set(serializeComposerDoc(editor.state.doc).skills);
        for (const name of skills) {
          if (existing.has(name) || !isValidEntityRef('skill', name)) {
            continue;
          }
          existing.add(name);
          insertInlineEntityAt(editor, editor.state.selection.from, {
            kind: 'skill',
            ref: name,
            href: '',
          });
        }
      },
      [editor],
    );
    const pickPrompt = useCallback(
      (option: PromptPickerOption) => {
        insertPlainText(option.prompt.description, pickerAt.current);
        insertSkills(option.prompt.skills);
        closePicker();
      },
      [insertPlainText, insertSkills, closePicker],
    );
    const editPrompt = useCallback(
      (option: PromptPickerOption) => {
        const orgId = latest.current.promptScope?.orgId ?? '';
        closePicker();
        if (!orgId) {
          return;
        }
        void openPromptEditor({ orgId, prompt: option.prompt });
      },
      [closePicker],
    );
    const createPrompt = useCallback(() => {
      const scope = latest.current.promptScope;
      closePicker();
      if (!scope?.orgId) {
        return;
      }
      void openPromptEditor({
        orgId: scope.orgId,
        ...(scope.agentId ? { initialAgentId: scope.agentId } : {}),
      });
    }, [closePicker]);
    const openPromptPicker = useCallback(
      (anchor?: PickerAnchor | null) => {
        if (latest.current.disabled) {
          return;
        }
        pickerAt.current = editor.state.selection.from;
        pickerToken.current = '';
        editor.commands.focus();
        setPicker({
          mode: 'prompt',
          anchor: anchor ?? pickerAnchorAt(editor, pickerAt.current),
        });
      },
      [editor],
    );
    const openSkillPicker = useCallback(
      (anchor?: PickerAnchor | null) => {
        if (latest.current.disabled) {
          return;
        }
        pickerAt.current = editor.state.selection.from;
        pickerToken.current = '';
        editor.commands.focus();
        setPicker({
          mode: 'skill',
          anchor: anchor ?? pickerAnchorAt(editor, pickerAt.current),
        });
      },
      [editor],
    );
    useImperativeHandle(
      ref,
      () => ({
        getPayload: () => serializeComposerDoc(editor.state.doc),
        clear: () => {
          clearComposerDraft(latest.current.draftKey);
          editor.commands.clearContent();
        },
        focus: () => editor.commands.focus(),
        insertFileMention,
        insertEntity,
        insertPreviewElement,
        insertPlainText,
        insertSkills,
        replacePlainText,
        setVoiceText: (text: string) => applyVoiceRangeText(editor, text),
        commitVoiceText: () => commitVoiceRange(editor),
        cancelVoiceText: () => cancelVoiceRange(editor),
        posAtPoint,
        insertFileLinks,
        openPromptPicker,
        openSkillPicker,
      }),
      [
        editor,
        insertFileMention,
        insertEntity,
        insertPreviewElement,
        insertPlainText,
        insertSkills,
        replacePlainText,
        posAtPoint,
        insertFileLinks,
        openPromptPicker,
        openSkillPicker,
      ],
    );
    return (
      <>
        <div className="relative flex min-h-0 min-w-0 flex-1">
          <EditorContent
            editor={editor}
            className={
              props.disabled
                ? 'min-h-0 min-w-0 flex-1 overflow-y-auto opacity-50'
                : 'min-h-0 min-w-0 flex-1 overflow-y-auto'
            }
          />
          {props.cornerAction ? (
            <div className="absolute top-1 right-2 z-10">{props.cornerAction}</div>
          ) : null}
        </div>
        {picker?.mode === 'skill'
          ? createPortal(
              <SkillPicker
                options={skills.options}
                loading={skills.loading}
                anchor={picker.anchor}
                onEdit={editSkill}
                onCreate={createSkill}
                onCreateWithAgent={props.onCreateSkillWithAgent ? createSkillWithAgent : undefined}
                onPick={pickSkill}
                onClose={closePicker}
                onEsc={escPicker}
              />,
              document.body,
            )
          : null}
        {picker?.mode === 'improve-skill'
          ? createPortal(
              <SkillPicker
                options={orgSkills.options}
                loading={orgSkills.loading}
                anchor={picker.anchor}
                ariaLabel="Choose a skill to improve"
                testId="improve-skill-picker"
                strings={{
                  placeholder: 'Search skills',
                  loading: 'Loading skills…',
                  empty: 'No organization skills yet',
                  noMatch: (query: string) => `No skills match "${query}"`,
                }}
                onEdit={editSkill}
                onPick={pickImproveSkill}
                onClose={closePicker}
                onEsc={escPicker}
              />,
              document.body,
            )
          : null}
        {picker?.mode === 'prompt'
          ? createPortal(
              <PromptPicker
                options={prompts.options}
                loading={prompts.loading}
                error={prompts.error}
                anchor={picker.anchor}
                onPick={pickPrompt}
                onEdit={editPrompt}
                onCreate={createPrompt}
                onClose={closePicker}
                onEsc={escPicker}
              />,
              document.body,
            )
          : null}
      </>
    );
  },
);
