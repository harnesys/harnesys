import Editor, { type OnMount } from '@monaco-editor/react';
import { useQueryClient } from '@tanstack/react-query';
import type { editor } from 'monaco-editor';
import { useEffect, useRef, useState } from 'react';
import { writeContentFile } from '@/shared/api/content';
import type { ContentSearchFile, ContentSearchMatch } from '@/shared/api/content-search';
import { detectLanguage, monacoLanguageId } from '@/shared/lib/editor-languages';
import { useEditorPreferences } from '@/shared/lib/editor-preferences';
import { MonacoBoundary } from '@/shared/ui/monaco-boundary';
import { useTheme } from '@/shared/ui/theme-provider';
import { toast } from '@/shared/ui/toast';
import { createEditorOptions, editorThemeName } from '@/widgets/file-pane/model/editor-setup';
import { defineAppThemes } from '@/widgets/file-pane/ui/monaco-themes';

type Monaco = Parameters<OnMount>[1];
type Decorations = editor.IEditorDecorationsCollection;
type SaveState = 'idle' | 'saving' | 'saved' | 'failed';

const SAVE_DELAY_MS = 600;
const SAVE_STATUS_LABEL: Record<Exclude<SaveState, 'idle'>, string> = {
  saving: 'Saving…',
  saved: 'Saved',
  failed: 'Save failed',
};

interface FindPreviewEditorProps {
  orgId: string;
  file: ContentSearchFile;
  match: ContentSearchMatch;
  content: string;
  etag: string | null;
}

export function FindPreviewEditor({ orgId, file, match, content, etag }: FindPreviewEditorProps) {
  const queryClient = useQueryClient();
  const { theme } = useTheme();
  const prefs = useEditorPreferences();
  const editorRef = useRef<editor.IStandaloneCodeEditor | null>(null);
  const monacoRef = useRef<Monaco | null>(null);
  const decorationsRef = useRef<Decorations | null>(null);
  const [draft, setDraft] = useState(content);
  const draftRef = useRef(content);
  draftRef.current = draft;
  const persistedRef = useRef(content);
  const etagRef = useRef(etag);
  const queueRef = useRef<Promise<void>>(Promise.resolve());
  const [saveState, setSaveState] = useState<SaveState>('idle');
  const persistRef = useRef<(snapshot: string) => void>(() => {});
  persistRef.current = (snapshot) => {
    if (snapshot === persistedRef.current) {
      return;
    }
    queueRef.current = queueRef.current.then(async () => {
      if (snapshot === persistedRef.current) {
        return;
      }
      setSaveState('saving');
      try {
        const result = await writeContentFile({
          orgId,
          sourceId: file.sourceId,
          path: file.path,
          content: snapshot,
          ...(etagRef.current ? { ifMatch: etagRef.current } : {}),
        });
        etagRef.current = result.etag;
        persistedRef.current = snapshot;
        setSaveState(draftRef.current === snapshot ? 'saved' : 'idle');
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: ['find-in-files'] }),
          queryClient.invalidateQueries({ queryKey: ['find-in-files-preview'] }),
          queryClient.invalidateQueries({ queryKey: ['source-file-content'] }),
          queryClient.invalidateQueries({ queryKey: ['sources'] }),
          queryClient.invalidateQueries({ queryKey: ['projects'] }),
        ]);
      } catch (error) {
        setSaveState('failed');
        toast.add({
          title: 'Could not save file',
          description: error instanceof Error ? error.message : 'Request failed',
        });
      }
    });
  };
  useEffect(() => {
    if (draft === persistedRef.current) {
      return;
    }
    const timer = setTimeout(() => persistRef.current(draft), SAVE_DELAY_MS);
    return () => clearTimeout(timer);
  }, [draft]);
  useEffect(() => {
    if (draftRef.current === persistedRef.current && content !== persistedRef.current) {
      persistedRef.current = content;
      draftRef.current = content;
      etagRef.current = etag;
      setDraft(content);
    }
  }, [content, etag]);
  useEffect(() => {
    return () => {
      const latest = draftRef.current;
      if (latest !== persistedRef.current) {
        persistRef.current(latest);
      }
    };
  }, []);
  const handleBeforeMount = (monaco: Monaco) => {
    defineAppThemes(monaco);
  };
  const handleMount: OnMount = (editorInstance, monaco) => {
    editorRef.current = editorInstance;
    monacoRef.current = monaco;
    decorationsRef.current = editorInstance.createDecorationsCollection([]);
    applyDecorations(editorInstance, monaco, decorationsRef.current, file);
    focusMatch(editorInstance, match);
    editorInstance.onDidBlurEditorText(() => {
      if (draftRef.current !== persistedRef.current) {
        persistRef.current(draftRef.current);
      }
    });
    editorInstance.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => {
      persistRef.current(draftRef.current);
    });
  };
  useEffect(() => {
    const editorInstance = editorRef.current;
    const monaco = monacoRef.current;
    const collection = decorationsRef.current;
    if (!editorInstance || !monaco || !collection) {
      return;
    }
    applyDecorations(editorInstance, monaco, collection, file);
  }, [file]);
  useEffect(() => {
    const editorInstance = editorRef.current;
    if (!editorInstance) {
      return;
    }
    focusMatch(editorInstance, { line: match.line, column: match.column });
  }, [match.line, match.column]);
  const language = detectLanguage(file.path) ?? 'plaintext';
  return (
    <div className="relative h-full">
      <MonacoBoundary>
        <Editor
          key={`${file.sourceId}:${file.path}`}
          height="100%"
          language={monacoLanguageId(language)}
          theme={editorThemeName(theme)}
          value={draft}
          loading={null}
          beforeMount={handleBeforeMount}
          onMount={handleMount}
          onChange={(next) => setDraft(next ?? '')}
          options={{
            ...createEditorOptions(prefs),
            folding: false,
            glyphMargin: false,
            minimap: { enabled: false },
            stickyScroll: { enabled: false },
            renderLineHighlight: 'none',
            selectionHighlight: false,
            occurrencesHighlight: 'off',
            overviewRulerLanes: 0,
            hideCursorInOverviewRuler: true,
            contextmenu: false,
            links: false,
            cursorBlinking: 'solid',
            lineDecorationsWidth: 4,
            lineNumbersMinChars: 3,
            padding: { top: 4, bottom: 4 },
          }}
        />
      </MonacoBoundary>
      {saveState === 'idle' ? null : (
        <span
          className="pointer-events-none absolute top-1 right-2 z-10 rounded bg-background/85 px-1.5 py-0.5 text-[10px] text-muted-foreground"
          data-testid="find-in-files-preview-save"
        >
          {SAVE_STATUS_LABEL[saveState]}
        </span>
      )}
    </div>
  );
}

function focusMatch(
  editorInstance: editor.IStandaloneCodeEditor,
  match: { line: number; column: number },
) {
  const model = editorInstance.getModel();
  if (!model) {
    return;
  }
  const lineCount = model.getLineCount();
  if (match.line > lineCount) {
    return;
  }
  const position = {
    lineNumber: match.line,
    column: Math.min(match.column, model.getLineMaxColumn(match.line)),
  };
  editorInstance.setPosition(position);
  editorInstance.revealLineInCenterIfOutsideViewport(match.line);
}

function applyDecorations(
  editorInstance: editor.IStandaloneCodeEditor,
  monaco: Monaco,
  collection: Decorations,
  file: ContentSearchFile,
) {
  const model = editorInstance.getModel();
  if (!model) {
    return;
  }
  const decorations: editor.IModelDeltaDecoration[] = [];
  for (const item of file.matches) {
    if (item.line > model.getLineCount()) {
      continue;
    }
    const lineText = model.getLineContent(item.line);
    const aligned = item.text === lineText;
    const start = aligned ? item.start : item.column - 1;
    const end = aligned ? item.end : start + (item.end - item.start);
    if (end <= start || start >= lineText.length) {
      continue;
    }
    decorations.push({
      range: new monaco.Range(item.line, start + 1, item.line, Math.min(end, lineText.length) + 1),
      options: { inlineClassName: 'find-preview-match' },
    });
  }
  collection.set(decorations);
}
