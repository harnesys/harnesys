import type { WorkflowSpec } from '@harnesys/contracts';
import { Editor } from '@monaco-editor/react';
import { useEffect, useRef, useState } from 'react';
import { MonacoBoundary } from '@/shared/ui/monaco-boundary';
import { useTheme } from '@/shared/ui/theme-provider';
import { editorThemeName } from '@/widgets/file-pane/model/editor-setup';
import { defineAppThemes } from '@/widgets/file-pane/ui/monaco-themes';
import { formatWorkflowSpecJson, parseWorkflowSpecText } from '../model/workflow-editor-model';

export function WorkflowJsonTab({
  spec,
  onChange,
  readOnly = false,
}: {
  spec: WorkflowSpec;
  onChange: (spec: WorkflowSpec) => void;
  readOnly?: boolean;
}) {
  const { theme } = useTheme();
  const initialText = formatWorkflowSpecJson(spec);
  const [text, setText] = useState(() => initialText);
  const [errors, setErrors] = useState<string[]>([]);
  const lastSpecRef = useRef(initialText);
  const lastEmittedRef = useRef(initialText);

  useEffect(() => {
    const formatted = formatWorkflowSpecJson(spec);
    if (formatted === lastSpecRef.current) {
      return;
    }
    lastSpecRef.current = formatted;
    if (formatted === lastEmittedRef.current) {
      return;
    }
    setText(formatted);
    setErrors([]);
  }, [spec]);

  const handleChange = (next: string | undefined) => {
    if (readOnly) {
      return;
    }
    const value = next ?? '';
    setText(value);
    const parsed = parseWorkflowSpecText(value);
    if (!parsed.ok) {
      setErrors(parsed.errors);
      return;
    }
    setErrors([]);
    lastEmittedRef.current = formatWorkflowSpecJson(parsed.spec);
    onChange(parsed.spec);
  };
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2 p-2" data-testid="workflow-json-tab">
      <div className="min-h-0 flex-1 overflow-hidden rounded-lg border">
        <MonacoBoundary
          fallback={<span className="p-3 text-muted-foreground text-xs">Loading editor...</span>}
        >
          <Editor
            height="100%"
            value={text}
            language="json"
            theme={editorThemeName(theme)}
            options={{
              minimap: { enabled: false },
              formatOnPaste: true,
              formatOnType: true,
              tabSize: 2,
              fontSize: 12,
              readOnly,
            }}
            loading={<span className="p-3 text-muted-foreground text-xs">Loading editor...</span>}
            beforeMount={defineAppThemes}
            onChange={readOnly ? undefined : handleChange}
          />
        </MonacoBoundary>
      </div>
      {errors.length === 0 ? null : (
        <div className="max-h-28 shrink-0 overflow-y-auto rounded-md bg-destructive/10 px-3 py-2 text-destructive text-xs">
          {errors.map((error, index) => (
            <div key={`${index}-${error}`} className="break-words">
              {error}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
