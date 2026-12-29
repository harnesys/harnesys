import { useQueryClient } from '@tanstack/react-query';
import type { editor } from 'monaco-editor';
import { useEffect, useRef } from 'react';
import { writeProjectFileContent } from '@/shared/api/files';
import { type GitCheckoutScope, invalidateGitQueries, stageGit } from '@/shared/api/git';
import { useEditorPreferences } from '@/shared/lib/editor-preferences';
import { ensureMonaco, type Monaco } from '@/shared/lib/monaco';
import { toast } from '@/shared/ui/toast';
import { editorThemeName } from '@/widgets/file-pane/model/editor-setup';
import { defineAppThemes } from '@/widgets/file-pane/ui/monaco-themes';
import { bindEditorDiffLsp, type DiffLspSlot, releaseDiffLsp } from './monaco-diff-lsp';

let monacoPromise: Promise<Monaco> | null = null;

export function MonacoDiffEditor({
  theme,
  language,
  original,
  modified,
  path,
  sideBySide,
  projectId,
  checkout,
  restage,
}: {
  theme: 'dark' | 'light' | 'system';
  language: string;
  original: string;
  modified: string;
  path: string;
  sideBySide: boolean;
  projectId: string;
  checkout?: GitCheckoutScope;
  restage: boolean;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const editorRef = useRef<editor.IStandaloneDiffEditor | null>(null);
  const lspSlot = useRef<DiffLspSlot>({ current: null, key: null });
  const applyingRef = useRef(false);
  const textRef = useRef({ original, modified });
  const sideRef = useRef(sideBySide);
  const persistRef = useRef({ projectId, path, checkout, restage });
  const prefs = useEditorPreferences();
  const queryClient = useQueryClient();
  textRef.current = { original, modified };
  sideRef.current = sideBySide;
  persistRef.current = { projectId, path, checkout, restage };

  useEffect(() => {
    const container = containerRef.current;
    if (!container) {
      return;
    }
    let cancelled = false;
    let removeTypingBlock = () => {};
    const written = { current: null as string | null };
    if (!monacoPromise) {
      monacoPromise = ensureMonaco();
    }
    void (async () => {
      const monaco = await monacoPromise;
      if (cancelled || !container.isConnected) {
        return;
      }
      defineAppThemes(monaco);
      container.replaceChildren();
      const diffEditor = monaco.editor.createDiffEditor(container, {
        readOnly: false,
        originalEditable: false,
        renderSideBySide: sideRef.current,
        useInlineViewWhenSpaceIsLimited: false,
        renderMarginRevertIcon: true,
        renderGutterMenu: false,
        renderIndicators: true,
        renderOverviewRuler: true,
        ignoreTrimWhitespace: false,
        diffAlgorithm: 'advanced',
        diffWordWrap: 'off',
        minimap: { enabled: false },
        glyphMargin: true,
        fontSize: prefs.fontSize,
        fontFamily: prefs.fontFamily,
        fontLigatures: prefs.fontLigatures,
        lineHeight: Math.round(prefs.fontSize * 1.5),
        letterSpacing: 0,
        wordWrap: 'off',
        stickyScroll: { enabled: false },
        scrollBeyondLastLine: false,
        automaticLayout: true,
        overviewRulerLanes: 3,
        hideCursorInOverviewRuler: true,
        scrollbar: {
          verticalScrollbarSize: 10,
          horizontalScrollbarSize: 8,
          useShadows: false,
          alwaysConsumeMouseWheel: true,
        },
        folding: false,
        lineDecorationsWidth: 12,
        lineNumbersMinChars: 3,
        diffCodeLens: false,
        dropIntoEditor: { enabled: false },
        unicodeHighlight: {
          ambiguousCharacters: false,
          invisibleCharacters: false,
          nonBasicASCII: false,
        },
        padding: { top: 8, bottom: 24 },
        theme: editorThemeName(theme),
      });
      editorRef.current = diffEditor;
      const modifiedEditor = diffEditor.getModifiedEditor();
      removeTypingBlock = blockTyping(modifiedEditor);
      modifiedEditor.onDidChangeModelContent(() => {
        if (applyingRef.current) {
          return;
        }
        const value = modifiedEditor.getValue();
        if (
          sameText(value, textRef.current.modified) ||
          (written.current !== null && sameText(value, written.current))
        ) {
          return;
        }
        written.current = value;
        const target = persistRef.current;
        void persistWorkingTree(queryClient, target, value).catch((error: unknown) => {
          written.current = null;
          applyingRef.current = true;
          modifiedEditor.setValue(textRef.current.modified);
          applyingRef.current = false;
          const message = error instanceof Error ? error.message : 'Could not write the file';
          toast.add({ title: 'Revert failed', description: message });
        });
      });
      applyModels({
        monaco,
        editor: diffEditor,
        language,
        filePath: path,
        text: textRef.current,
        applying: applyingRef,
      });
      const opened = persistRef.current;
      bindEditorDiffLsp(monaco, diffEditor, lspSlot.current, {
        projectId: opened.projectId,
        path: opened.path,
        ...(opened.checkout ? { worktreeId: opened.checkout.worktreeId } : {}),
      });
      monaco.editor.remeasureFonts();
      layoutDiff(container, diffEditor);
    })();
    const observer = new ResizeObserver(() => {
      const editor = editorRef.current;
      if (editor) {
        layoutDiff(container, editor);
      }
    });
    observer.observe(container);
    return () => {
      cancelled = true;
      observer.disconnect();
      removeTypingBlock();
      releaseDiffLsp(lspSlot.current);
      const editor = editorRef.current;
      editorRef.current = null;
      if (editor) {
        const models = editor.getModel();
        editor.setModel(null);
        editor.dispose();
        models?.original.dispose();
        models?.modified.dispose();
      }
    };
  }, [language, path, prefs.fontFamily, prefs.fontLigatures, prefs.fontSize, queryClient, theme]);

  useEffect(() => {
    const editor = editorRef.current;
    if (!editor) {
      return;
    }
    editor.updateOptions({ renderSideBySide: sideBySide });
  }, [sideBySide]);

  useEffect(() => {
    const editor = editorRef.current;
    if (!editor || !monacoPromise) {
      return;
    }
    let cancelled = false;
    void monacoPromise.then((monaco) => {
      if (cancelled || editorRef.current !== editor) {
        return;
      }
      releaseDiffLsp(lspSlot.current);
      applyModels({
        monaco,
        editor,
        language,
        filePath: path,
        text: { original, modified },
        applying: applyingRef,
      });
      const target = persistRef.current;
      bindEditorDiffLsp(monaco, editor, lspSlot.current, {
        projectId: target.projectId,
        path: target.path,
        ...(target.checkout ? { worktreeId: target.checkout.worktreeId } : {}),
      });
    });
    return () => {
      cancelled = true;
    };
  }, [language, modified, original, path]);

  useEffect(() => {
    const promise = monacoPromise;
    if (!promise) {
      return;
    }
    const worktreeId = checkout?.worktreeId;
    let cancelled = false;
    void promise.then((monaco) => {
      if (cancelled || !editorRef.current) {
        return;
      }
      bindEditorDiffLsp(monaco, editorRef.current, lspSlot.current, {
        projectId,
        path,
        ...(worktreeId ? { worktreeId } : {}),
      });
    });
    return () => {
      cancelled = true;
    };
  }, [checkout?.worktreeId, path, projectId]);

  useEffect(() => {
    if (!monacoPromise) {
      return;
    }
    void monacoPromise.then((monaco) => {
      defineAppThemes(monaco);
      monaco.editor.setTheme(editorThemeName(theme));
    });
  }, [theme]);

  return <div ref={containerRef} className="absolute inset-0" />;
}

function layoutDiff(container: HTMLElement, diffEditor: editor.IStandaloneDiffEditor) {
  const width = container.clientWidth;
  const height = container.clientHeight;
  if (width > 0 && height > 0) {
    diffEditor.layout({ width, height });
  }
}

function applyModels(input: {
  monaco: Monaco;
  editor: editor.IStandaloneDiffEditor;
  language: string;
  filePath: string;
  text: { original: string; modified: string };
  applying: { current: boolean };
}) {
  const { monaco, editor: diffEditor, language, filePath, text, applying } = input;
  applying.current = true;
  try {
    const previous = diffEditor.getModel();
    diffEditor.setModel(null);
    previous?.original.dispose();
    previous?.modified.dispose();
    const originalModel = createTextModel(monaco, text.original, language, 'original', filePath);
    const modifiedModel = createTextModel(monaco, text.modified, language, 'modified', filePath);
    diffEditor.setModel({ original: originalModel, modified: modifiedModel });
  } finally {
    queueMicrotask(() => {
      applying.current = false;
    });
  }
}

function createTextModel(
  monaco: Monaco,
  value: string,
  language: string,
  side: 'original' | 'modified',
  filePath: string,
) {
  const uri = monaco.Uri.parse(`inmemory://diff/${side}/${encodeURI(filePath)}`);
  monaco.editor.getModel(uri)?.dispose();
  return monaco.editor.createModel(stripBom(value), language, uri);
}

function stripBom(value: string): string {
  return value.charCodeAt(0) === 0xfeff ? value.slice(1) : value;
}

function sameText(left: string, right: string): boolean {
  return left.replaceAll('\r\n', '\n') === right.replaceAll('\r\n', '\n');
}

function blockTyping(codeEditor: editor.IStandaloneCodeEditor): () => void {
  const subscription = codeEditor.onKeyDown((event) => {
    const key = event.browserEvent.key;
    const chord = event.metaKey || event.ctrlKey || event.altKey;
    const lower = key.toLowerCase();
    if (chord && (lower === 'v' || lower === 'x')) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    if (chord) {
      return;
    }
    const typing =
      key.length === 1 ||
      key === 'Enter' ||
      key === 'Backspace' ||
      key === 'Delete' ||
      key === 'Tab';
    if (typing) {
      event.preventDefault();
      event.stopPropagation();
    }
  });
  return () => subscription.dispose();
}

async function persistWorkingTree(
  queryClient: ReturnType<typeof useQueryClient>,
  target: { projectId: string; path: string; checkout?: GitCheckoutScope; restage: boolean },
  content: string,
) {
  await writeProjectFileContent(target.projectId, {
    path: target.path,
    content,
    ...(target.checkout ? { worktreeId: target.checkout.worktreeId } : {}),
  });
  if (target.restage) {
    await stageGit(target.projectId, [target.path], target.checkout);
  }
  invalidateGitQueries(queryClient, target.projectId);
}
