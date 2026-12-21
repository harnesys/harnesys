import { Editor } from '@monaco-editor/react';
import type { ReactNode } from 'react';
import { MonacoBoundary } from '@/shared/ui/monaco-boundary';
import { Textarea } from '@/shared/ui/textarea';
import { useTheme } from '@/shared/ui/theme-provider';
import { editorThemeName } from '@/widgets/file-pane/model/editor-setup';
import { defineAppThemes } from '@/widgets/file-pane/ui/monaco-themes';
import { InspectorField } from './workflow-inspector-fields';

export interface CodeInspectorFieldProps {
  id: string;
  label: string;
  value: string;
  language: string;
  onChange: (value: string) => void;
  path: string;
  height?: number;
  placeholder?: string;
  description?: ReactNode;
}

export function CodeInspectorField({
  id,
  label,
  value,
  language,
  onChange,
  path,
  height = 140,
  placeholder,
  description,
}: CodeInspectorFieldProps) {
  const { theme } = useTheme();
  return (
    <InspectorField label={label} htmlFor={id} description={description}>
      <div
        className="overflow-hidden rounded-md border bg-background"
        style={{ height }}
        data-testid={id}
      >
        <MonacoBoundary
          fallback={
            <Textarea
              id={id}
              value={value}
              placeholder={placeholder}
              aria-label={label}
              className="field-sizing-fixed h-full min-h-0 w-full resize-none rounded-none border-0 bg-transparent px-2 py-1.5 font-mono text-xs focus-visible:ring-0"
              onChange={(event) => onChange(event.target.value)}
            />
          }
        >
          <Editor
            height="100%"
            path={path}
            value={value}
            language={language}
            theme={editorThemeName(theme)}
            options={{
              minimap: { enabled: false },
              scrollBeyondLastLine: false,
              wordWrap: 'on',
              automaticLayout: true,
              fontSize: 12,
              tabSize: 2,
              insertSpaces: true,
              tabCompletion: 'off' as const,
              lineNumbers: 'off' as const,
              folding: false,
              renderLineHighlight: 'none' as const,
              padding: { top: 6, bottom: 6 },
              scrollbar: {
                vertical: 'auto' as const,
                horizontal: 'hidden' as const,
                useShadows: false,
                verticalScrollbarSize: 8,
              },
              ariaLabel: label,
              lineNumbersMinChars: 0,
              glyphMargin: false,
              lineDecorationsWidth: 4,
              overviewRulerLanes: 0,
              hideCursorInOverviewRuler: true,
              occurrencesHighlight: 'off' as const,
              renderValidationDecorations: 'off' as const,
              unicodeHighlight: { ambiguousCharacters: false },
              quickSuggestions: false,
              suggestOnTriggerCharacters: false,
              contextmenu: false,
            }}
            loading={
              <span className="p-2 text-[11px] text-muted-foreground">Loading editor...</span>
            }
            beforeMount={defineAppThemes}
            onChange={(next) => onChange(next ?? '')}
          />
        </MonacoBoundary>
      </div>
    </InspectorField>
  );
}
