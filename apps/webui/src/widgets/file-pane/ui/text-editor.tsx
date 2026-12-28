// biome-ignore-all lint/style/noExcessiveLinesPerFile: editor wiring stays with the component
import type { OnMount } from '@monaco-editor/react';
import { useQuery } from '@tanstack/react-query';
import { Loader2Icon } from 'lucide-react';
import type { editor } from 'monaco-editor';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { remappedPathAfterMove, useIdeStore } from '@/features/ide';
import {
  type FileRef,
  fileRefKey,
  fileRefPath,
  textContentBackend,
  writableTextContentBackend,
} from '@/features/open-file';
import { detectLanguage } from '@/shared/lib/editor-languages';
import { useEditorPreferences } from '@/shared/lib/editor-preferences';
import { useShortcut } from '@/shared/services/shortcuts';
import { useTheme } from '@/shared/ui/theme-provider';
import {
  peekPendingReveal,
  subscribePendingReveal,
  takePendingReveal,
} from '../model/definition-reveal';
import {
  editorLanguageKey,
  loadEditorLanguages,
  saveEditorLanguages,
} from '../model/editor-languages';
import { createEditorOptions, editorThemeName } from '../model/editor-setup';
import {
  editorModelPath,
  isBinaryContentError,
  lspStatusHintFor,
} from '../model/text-editor-target';
import { useDocumentViewerMode } from '../model/use-document-viewer-mode';
import { useEditorLspBridge } from '../model/use-editor-lsp-bridge';
import { useFileDisplayPath } from '../model/use-file-display-path';
import { useFlushOnWindowChange, useTextPersistence } from '../model/use-text-persistence';
import { setMonacoProjectContext } from './monaco-project-context';
import { TextEditorView } from './text-editor-view';
import { useEditorMenus } from './use-editor-menus';
import { useHoverPeek } from './use-hover-peek';
import { useMonacoEditorBinding } from './use-monaco-editor-binding';
import { useReferencePeek } from './use-reference-peek';

export function TextEditor({
  target,
  dirty,
  active = true,
}: {
  target: FileRef;
  dirty: boolean;
  active?: boolean;
}) {
  const backend = textContentBackend(target);
  if (!backend) {
    throw new Error(`file ref has no text backend: ${target.source}`);
  }
  const readOnly = writableTextContentBackend(target) === null;
  const path = fileRefPath(target);
  const displayPath = useFileDisplayPath(target);
  const project = target.source === 'project' ? target : null;
  const projectId = project?.projectId ?? '';
  const worktreeId = project?.worktreeId;
  const scopeSource = project ? project.projectId : fileRefKey(target);
  const lspScopeSource = worktreeId ? `${scopeSource}:${worktreeId}` : scopeSource;
  const { theme } = useTheme();
  const prefs = useEditorPreferences();
  const autoSaveModeRef = useRef(prefs.autoSaveMode);
  autoSaveModeRef.current = prefs.autoSaveMode;
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const draftsRef = useRef(drafts);
  draftsRef.current = drafts;
  const [viewPath, setViewPath] = useState<string | null>(null);
  const [langOverrides, setLangOverrides] = useState<Record<string, string>>(() =>
    loadEditorLanguages(),
  );
  const resolved = editorThemeName(theme);
  const scopeKey = backend.key;
  const { flushIfDirty, requestSave } = useTextPersistence({ setDrafts, draftsRef });
  const contentQuery = useQuery({
    queryKey: backend.queryKey,
    queryFn: backend.read,
    retry: (_failureCount, error) => !isBinaryContentError(error),
  });
  useEffect(() => {
    if (Object.hasOwn(draftsRef.current, scopeKey)) {
      setViewPath(scopeKey);
      return;
    }
    if (contentQuery.data === undefined) {
      return;
    }
    const text = contentQuery.data;
    setDrafts((prev) => (Object.hasOwn(prev, scopeKey) ? prev : { ...prev, [scopeKey]: text }));
    setViewPath(scopeKey);
  }, [scopeKey, contentQuery.data]);
  const prevServerTextRef = useRef<string | null>(null);
  useEffect(() => {
    const data = contentQuery.data;
    if (data === undefined) {
      return;
    }
    const prevServer = prevServerTextRef.current;
    prevServerTextRef.current = data;
    const current = draftsRef.current[scopeKey];
    if (current === undefined || prevServer === null || prevServer === data) {
      return;
    }
    if (current === prevServer) {
      setDrafts((prev) => ({ ...prev, [scopeKey]: data }));
    }
  }, [contentQuery.data, scopeKey]);
  const lastActiveRef = useRef<{ target: FileRef; scopeKey: string } | null>(null);
  const editorRef = useRef<editor.IStandaloneCodeEditor | null>(null);
  const activeRef = useRef(active);
  activeRef.current = active;
  useEffect(() => {
    if (!active) {
      return;
    }
    const frame = requestAnimationFrame(() => {
      editorRef.current?.layout();
    });
    return () => cancelAnimationFrame(frame);
  }, [active]);
  useEffect(() => {
    const prev = lastActiveRef.current;
    lastActiveRef.current = { target, scopeKey };
    if (!prev || prev.scopeKey === scopeKey) {
      return;
    }
    setCursor({ line: 1, column: 1 });
    const prevProject = prev.target.source === 'project' ? prev.target : null;
    if (
      prevProject &&
      !prevProject.worktreeId &&
      !worktreeId &&
      remappedPathAfterMove(projectId, prevProject.path) === path
    ) {
      setDrafts((prevDrafts) => {
        if (!Object.hasOwn(prevDrafts, prevProject.path)) {
          return prevDrafts;
        }
        const { [prevProject.path]: text, ...rest } = prevDrafts;
        if (Object.hasOwn(rest, path)) {
          return rest;
        }
        return { ...rest, [path]: text };
      });
      return;
    }
    if (autoSaveModeRef.current === 'onFocusChange') {
      void flushIfDirty(prev.target);
    }
  }, [path, scopeKey, projectId, worktreeId, flushIfDirty, target]);
  const flushRef = useRef(flushIfDirty);
  flushRef.current = flushIfDirty;
  useFlushOnWindowChange({ autoSaveModeRef, activeRef: lastActiveRef, flushRef });
  useEffect(() => {
    return () => {
      const active = lastActiveRef.current;
      if (active) {
        void flushIfDirty(active.target);
      }
    };
  }, [flushIfDirty]);
  const activePath = viewPath;
  const value = activePath ? (drafts[activePath] ?? '') : '';
  const serverText = contentQuery.data ?? '';
  useEffect(() => {
    if (readOnly || prefs.autoSaveMode !== 'afterDelay' || !activePath || value === serverText) {
      return;
    }
    const timer = setTimeout(() => {
      void flushRef.current(target);
    }, prefs.autoSaveDelayMs);
    return () => {
      clearTimeout(timer);
    };
  }, [readOnly, prefs.autoSaveMode, prefs.autoSaveDelayMs, activePath, value, serverText, target]);
  const save = useCallback(() => {
    if (readOnly || !activePath || activePath !== scopeKey) {
      return;
    }
    requestSave({ target, draft: drafts[scopeKey], dirty });
  }, [readOnly, activePath, scopeKey, target, drafts, dirty, requestSave]);
  const selectLanguage = useCallback(
    (targetPath: string, language: string | null) => {
      const key = editorLanguageKey(scopeSource, targetPath);
      const next = { ...langOverrides };
      if (language === null) {
        delete next[key];
      } else {
        next[key] = language;
      }
      setLangOverrides(next);
      saveEditorLanguages(next);
    },
    [scopeSource, langOverrides],
  );
  useShortcut('save', save, { enabled: active });
  const [cursor, setCursor] = useState({ line: 1, column: 1 });
  const detectedLanguage = activePath ? (detectLanguage(path) ?? 'plaintext') : 'plaintext';
  const languageOverride = activePath
    ? (langOverrides[editorLanguageKey(scopeSource, path)] ?? null)
    : null;
  const language = languageOverride ?? detectedLanguage;
  const { previewKind, mode, selectMode } = useDocumentViewerMode(
    activePath ? path : null,
    value === '',
  );
  const {
    status: lspStatus,
    pulse: lspPulse,
    gap: lspGap,
    installing: lspInstalling,
    restartFileServer,
    installFileServer,
  } = useEditorLspBridge(projectId, project && activePath ? path : null, language, worktreeId);
  const lspStatusHint = lspStatusHintFor(project !== null);
  const hidden = previewKind !== null && mode === 'view';
  const inactive = !active;
  const editorMenus = useEditorMenus();
  const {
    onReferenceTrigger,
    popup: referencePeek,
    isOpen: referencePeekOpen,
  } = useReferencePeek({
    project,
    path,
    currentContent: value,
    theme: resolved,
    editorRef,
    hidden: inactive || hidden || editorMenus.isOpen,
  });
  const { onHoverDwell, onHoverLeave, hoverPeek } = useHoverPeek({
    project,
    path,
    hidden: inactive || hidden || referencePeekOpen || editorMenus.isOpen,
  });
  const { handleBeforeMount, handleMount } = useMonacoEditorBinding({
    autoSaveModeRef,
    activeRef: lastActiveRef,
    isActive: () => activeRef.current,
    flushRef,
    editorRef,
    theme,
    setCursor,
    onReferenceTrigger,
    onHoverDwell,
    onHoverLeave,
    onContextMenu: editorMenus.onContextMenu,
    onCommandPalette: editorMenus.onCommandPalette,
    onSave: save,
  });
  useLayoutEffect(() => {
    if (!active) {
      return;
    }
    if (!project) {
      setMonacoProjectContext(null);
      return;
    }
    setMonacoProjectContext({
      projectId: project.projectId,
      filePath: viewPath ?? path,
    });
  }, [project, viewPath, path, active]);
  const [pendingReveal, setPendingRevealState] = useState(() => peekPendingReveal());
  const [editorEpoch, setEditorEpoch] = useState(0);
  useEffect(() => subscribePendingReveal(() => setPendingRevealState(peekPendingReveal())), []);
  useEffect(() => {
    if (!pendingReveal || editorEpoch === 0 || !active) {
      return;
    }
    if (!activePath || activePath !== scopeKey) {
      return;
    }
    const editor = editorRef.current;
    if (!editor) {
      return;
    }
    const reveal = takePendingReveal(path);
    if (!reveal) {
      return;
    }
    const position = { lineNumber: reveal.lineNumber, column: reveal.column };
    editor.setPosition(position);
    editor.revealPositionInCenter(position);
  }, [pendingReveal, editorEpoch, activePath, scopeKey, path, active]);
  const handleEditorMount: OnMount = (editorInstance, monaco) => {
    handleMount(editorInstance, monaco);
    setEditorEpoch((value) => value + 1);
  };
  const baseOptions = {
    ...createEditorOptions(prefs),
    hover: { enabled: 'off' as const },
    contextmenu: false,
  };
  const options = readOnly ? { ...baseOptions, readOnly: true } : baseOptions;
  if (!activePath) {
    if (contentQuery.isError) {
      return (
        <div className="flex flex-1 items-center justify-center bg-background px-4 text-muted-foreground text-sm">
          {isBinaryContentError(contentQuery.error)
            ? 'Binary content cannot be shown as text'
            : 'Failed to load file'}
        </div>
      );
    }
    return (
      <div className="flex flex-1 items-center justify-center bg-background text-muted-foreground">
        <Loader2Icon className="size-5 animate-spin" />
      </div>
    );
  }
  return (
    <>
      <TextEditorView
        projectId={lspScopeSource}
        lspSourceId={project ? projectId : undefined}
        path={path}
        displayPath={displayPath}
        modelPath={editorModelPath(target)}
        value={value}
        language={language}
        detectedLanguage={detectedLanguage}
        languageOverride={languageOverride}
        theme={resolved}
        options={options}
        previewKind={previewKind}
        previewRef={target}
        viewerMode={mode}
        readOnly={readOnly}
        dirty={dirty}
        cursor={cursor}
        lspStatus={lspStatus}
        lspPulse={lspPulse}
        lspStatusHint={lspStatusHint}
        lspGap={lspGap}
        lspInstalling={lspInstalling}
        beforeMount={handleBeforeMount}
        onMount={handleEditorMount}
        onChange={(text) => {
          draftsRef.current = { ...draftsRef.current, [activePath]: text };
          setDrafts((prev) => ({ ...prev, [activePath]: text }));
          useIdeStore.getState().setFileDirty(target, text !== serverText);
        }}
        onSelectLanguage={(next) => selectLanguage(path, next)}
        onSelectViewerMode={(next) => selectMode(path, next)}
        onRestartFileServer={restartFileServer}
        onInstallFileServer={installFileServer}
      />
      {referencePeek}
      {hoverPeek}
      {editorMenus.overlays}
    </>
  );
}
