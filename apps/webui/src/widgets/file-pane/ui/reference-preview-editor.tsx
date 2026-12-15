import Editor, { type OnMount } from '@monaco-editor/react';
import type { editor } from 'monaco-editor';
import { useEffect, useRef } from 'react';
import { useEditorPreferences } from '@/shared/lib/editor-preferences';
import { monacoLanguageId } from '@/shared/lib/monaco';
import { detectLanguage } from '@/shared/lib/tool-code';
import { MonacoBoundary } from '@/shared/ui/monaco-boundary';
import { createEditorOptions } from '../model/editor-setup';
import type { ReferenceRange } from '../model/reference-peek';
import { defineAppThemes } from './monaco-themes';

type Monaco = Parameters<OnMount>[1];
type Decorations = editor.IEditorDecorationsCollection;

interface ReferencePreviewEditorProps {
  path: string;
  content: string;
  theme: string;
  range: ReferenceRange;
}

export function ReferencePreviewEditor({
  path,
  content,
  theme,
  range,
}: ReferencePreviewEditorProps) {
  const prefs = useEditorPreferences();
  const editorRef = useRef<editor.IStandaloneCodeEditor | null>(null);
  const monacoRef = useRef<Monaco | null>(null);
  const decorationsRef = useRef<Decorations | null>(null);
  const handleBeforeMount = (monaco: Monaco) => {
    defineAppThemes(monaco);
  };
  const handleMount: OnMount = (editorInstance, monaco) => {
    editorRef.current = editorInstance;
    monacoRef.current = monaco;
    decorationsRef.current = editorInstance.createDecorationsCollection([]);
    applyHighlight(editorInstance, monaco, decorationsRef.current, range, content);
  };
  useEffect(() => {
    const editorInstance = editorRef.current;
    const monaco = monacoRef.current;
    const collection = decorationsRef.current;
    if (!editorInstance || !monaco || !collection) {
      return;
    }
    applyHighlight(editorInstance, monaco, collection, range, content);
  }, [range, content]);
  const language = detectLanguage(path) ?? 'plaintext';
  return (
    <MonacoBoundary>
      <Editor
        key={path}
        height="100%"
        language={monacoLanguageId(language)}
        theme={theme}
        value={content}
        loading={null}
        beforeMount={handleBeforeMount}
        onMount={handleMount}
        options={{
          ...createEditorOptions(prefs),
          readOnly: true,
          domReadOnly: true,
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
  );
}

function applyHighlight(
  editorInstance: editor.IStandaloneCodeEditor,
  monaco: Monaco,
  collection: Decorations,
  range: ReferenceRange,
  content: string,
) {
  const model = editorInstance.getModel();
  if (!model || model.getValue() !== content) {
    return;
  }
  const lineCount = model.getLineCount();
  const startLineNumber = Math.max(1, Math.min(range.startLineNumber, lineCount));
  const endLineNumber = Math.max(startLineNumber, Math.min(range.endLineNumber, lineCount));
  const startMaxColumn = model.getLineMaxColumn(startLineNumber);
  const endMaxColumn = model.getLineMaxColumn(endLineNumber);
  const startColumn = Math.max(1, Math.min(range.startColumn, startMaxColumn));
  const endColumn =
    startLineNumber === endLineNumber
      ? Math.max(startColumn, Math.min(range.endColumn, startMaxColumn))
      : Math.min(Math.max(range.endColumn, 1), endMaxColumn);
  collection.set([
    {
      range: new monaco.Range(startLineNumber, startColumn, endLineNumber, endColumn),
      options: {
        className: 'reference-peek-line',
        inlineClassName: 'reference-peek-match',
      },
    },
  ]);
  editorInstance.revealLineInCenterIfOutsideViewport(startLineNumber);
}
