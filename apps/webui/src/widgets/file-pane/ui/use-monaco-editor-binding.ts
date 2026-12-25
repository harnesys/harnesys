import type { OnMount } from '@monaco-editor/react';
import type { editor } from 'monaco-editor';
import { useEffect, useRef } from 'react';
import type { FileRef } from '@/features/open-file';
import type { UiTheme } from '@/shared/lib/appearance';
import type { AutoSaveMode } from '@/shared/lib/editor-preferences';
import { editorThemeName } from '../model/editor-setup';
import type { HoverPeekTrigger } from '../model/hover-peek';
import type { ReferencePeekTrigger } from '../model/reference-peek';
import { bindMonacoDefinitionOpener } from './monaco-definition-nav';
import {
  bindMonacoEditorMenus,
  type EditorCommandPaletteTrigger,
  type EditorContextMenuTrigger,
} from './monaco-editor-menu';
import { bindMonacoHoverPeek } from './monaco-hover-peek';
import { ensureMonacoLanguageFeatures } from './monaco-language-features';
import { bindMonacoLanguageLinks } from './monaco-language-links';
import { bindMonacoNavigationLink } from './monaco-navigation-link';
import { bindMonacoReferencePeek } from './monaco-reference-peek';
import { defineAppThemes } from './monaco-themes';

interface UseMonacoEditorBindingArgs {
  autoSaveModeRef: { current: AutoSaveMode };
  activeRef: { current: { target: FileRef; scopeKey: string } | null };
  isActive: () => boolean;
  flushRef: { current: (target: FileRef) => Promise<void> };
  editorRef: { current: editor.IStandaloneCodeEditor | null };
  theme: UiTheme;
  setCursor: (cursor: { line: number; column: number }) => void;
  onReferenceTrigger: (trigger: ReferencePeekTrigger) => void;
  onHoverDwell: (trigger: HoverPeekTrigger) => void;
  onHoverLeave: (immediate?: boolean) => void;
  onContextMenu: (trigger: EditorContextMenuTrigger) => void;
  onCommandPalette: (trigger: EditorCommandPaletteTrigger) => void;
  onSave: () => void;
}

export function useMonacoEditorBinding(args: UseMonacoEditorBindingArgs) {
  const inputRef = useRef(args);
  inputRef.current = args;
  const importLinksDisposeRef = useRef<(() => void) | null>(null);
  const editorSubsDisposeRef = useRef<(() => void) | null>(null);
  useEffect(() => {
    return () => {
      editorSubsDisposeRef.current?.();
      editorSubsDisposeRef.current = null;
      importLinksDisposeRef.current?.();
      importLinksDisposeRef.current = null;
      inputRef.current.editorRef.current = null;
    };
  }, []);
  const handleBeforeMount = (monaco: Parameters<OnMount>[1]) => {
    defineAppThemes(monaco);
    void ensureMonacoLanguageFeatures(monaco);
  };
  const handleMount: OnMount = (editorInstance, monaco) => {
    const input = inputRef.current;
    input.editorRef.current = editorInstance;
    const flushOnEditorBlur = () => {
      if (input.autoSaveModeRef.current !== 'onFocusChange') {
        return;
      }
      const active = input.activeRef.current;
      if (active) {
        void input.flushRef.current(active.target);
      }
    };
    editorSubsDisposeRef.current?.();
    const blurText = editorInstance.onDidBlurEditorText(flushOnEditorBlur);
    const blurWidget = editorInstance.onDidBlurEditorWidget(flushOnEditorBlur);
    const cursorSub = editorInstance.onDidChangeCursorPosition((event) => {
      input.setCursor({ line: event.position.lineNumber, column: event.position.column });
    });
    editorSubsDisposeRef.current = () => {
      blurText.dispose();
      blurWidget.dispose();
      cursorSub.dispose();
    };
    importLinksDisposeRef.current?.();
    const languageLinksDispose = bindMonacoLanguageLinks(editorInstance);
    const definitionNavDispose = bindMonacoDefinitionOpener(monaco);
    const referencePeekDispose = bindMonacoReferencePeek(
      editorInstance,
      monaco,
      input.onReferenceTrigger,
    );
    const navigationLinkDispose = bindMonacoNavigationLink(editorInstance, monaco, input.isActive);
    const hoverPeekDispose = bindMonacoHoverPeek(editorInstance, monaco, {
      onDwell: input.onHoverDwell,
      onLeave: input.onHoverLeave,
    });
    const editorMenuDispose = bindMonacoEditorMenus(editorInstance, monaco, {
      onContextMenu: input.onContextMenu,
      onCommandPalette: input.onCommandPalette,
    });
    importLinksDisposeRef.current = () => {
      languageLinksDispose();
      definitionNavDispose();
      referencePeekDispose();
      navigationLinkDispose();
      hoverPeekDispose();
      editorMenuDispose();
    };
    editorInstance.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => {
      inputRef.current.onSave();
    });
    editorInstance.updateOptions({});
    defineAppThemes(monaco);
    void ensureMonacoLanguageFeatures(monaco);
    monaco.editor.setTheme(editorThemeName(input.theme));
  };
  return { handleBeforeMount, handleMount };
}
