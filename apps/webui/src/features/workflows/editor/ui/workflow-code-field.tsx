import { Editor, type OnMount } from '@monaco-editor/react';
import { SquarePenIcon } from 'lucide-react';
import type { editor, Position } from 'monaco-editor';
import { type ReactNode, useMemo, useRef, useState } from 'react';
import { Button } from '@/shared/ui/button';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/shared/ui/dialog';
import { FieldError } from '@/shared/ui/field';
import { highlightCode } from '@/shared/ui/markdown';
import { MonacoBoundary } from '@/shared/ui/monaco-boundary';
import { Textarea } from '@/shared/ui/textarea';
import { useTheme } from '@/shared/ui/theme-provider';
import { editorThemeName } from '@/widgets/file-pane/model/editor-setup';
import { defineAppThemes } from '@/widgets/file-pane/ui/monaco-themes';
import { InspectorField } from './workflow-inspector-fields';

export interface CodePreviewFieldProps {
  id: string;
  label: string;
  value: string;
  language: string;
  path: string;
  placeholder?: string;
  description?: ReactNode;
  modalDescription?: string;
  /** Template variables offered in the modal (insert buttons and `{{` autocomplete). */
  variables?: readonly string[];
  /** Return an error message to keep the dialog open, or null when applied. */
  onApply: (value: string) => string | null;
}

function highlightLanguage(language: string): string | undefined {
  if (language === 'shell') {
    return 'bash';
  }
  return language;
}

export function CodePreviewField({
  id,
  label,
  value,
  language,
  path,
  placeholder,
  description,
  modalDescription,
  variables,
  onApply,
}: CodePreviewFieldProps) {
  const { theme } = useTheme();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(value);
  const [error, setError] = useState<string | null>(null);
  const editorRef = useRef<editor.IStandaloneCodeEditor | null>(null);
  const templateVariables = variables ?? [];
  const previewHtml = useMemo(
    () => highlightCode(value, highlightLanguage(language)),
    [value, language],
  );
  const openDialog = () => {
    setDraft(value);
    setError(null);
    setOpen(true);
  };
  const apply = () => {
    const nextError = onApply(draft);
    if (nextError !== null) {
      setError(nextError);
      return;
    }
    setError(null);
    setOpen(false);
  };
  const insertVariable = (variable: string) => {
    const instance = editorRef.current;
    const selection = instance?.getSelection();
    if (instance !== null && selection !== null && selection !== undefined) {
      instance.executeEdits('workflow-prompt-variable', [
        {
          range: selection,
          text: `{{ ${variable} }}`,
          forceMoveMarkers: true,
        },
      ]);
      instance.focus();
      return;
    }
    setDraft((current) => `${current}${current.length === 0 ? '' : ' '}{{ ${variable} }}`);
  };
  const handleMount: OnMount = (instance, monaco) => {
    editorRef.current = instance;
    if (templateVariables.length === 0) {
      return;
    }
    const disposable = monaco.languages.registerCompletionItemProvider(language, {
      triggerCharacters: ['{', '.'],
      provideCompletionItems: (model: editor.ITextModel, position: Position) => {
        const line = model.getLineContent(position.lineNumber);
        const before = line.slice(0, position.column - 1);
        const match = /\{\{\s*([A-Za-z0-9_.-]*)$/.exec(before);
        if (match === null) {
          return { suggestions: [] };
        }
        const typed = match[1] ?? '';
        const range = new monaco.Range(
          position.lineNumber,
          position.column - typed.length,
          position.lineNumber,
          position.column,
        );
        return {
          suggestions: templateVariables
            .filter((variable) => variable.startsWith(typed))
            .map((variable) => ({
              label: variable,
              kind: monaco.languages.CompletionItemKind.Variable,
              insertText: variable,
              detail: 'Template variable',
              range,
              sortText: variable,
            })),
        };
      },
    });
    instance.onDidDispose(() => disposable.dispose());
  };
  return (
    <InspectorField label={label} htmlFor={id} description={description}>
      <div
        className="tool-code relative overflow-hidden rounded-md border bg-muted/30"
        data-testid={id}
      >
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          className="absolute top-1.5 right-1.5 z-10 text-muted-foreground hover:text-foreground"
          aria-label={`Edit ${label}`}
          title="Edit code"
          data-testid={`${id}-edit`}
          onClick={openDialog}
        >
          <SquarePenIcon className="size-3" />
        </Button>
        {value.trim().length === 0 ? (
          <p className="px-2.5 py-2 font-mono text-[10px] text-muted-foreground leading-4">
            {placeholder ?? 'Empty'}
          </p>
        ) : (
          <pre className="max-h-56 overflow-auto whitespace-pre-wrap break-words px-2.5 py-2 pr-9">
            <code
              className="hljs font-mono text-[10px] leading-4"
              dangerouslySetInnerHTML={{ __html: previewHtml }}
            />
          </pre>
        )}
      </div>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          className="h-[78vh] max-h-[calc(100dvh-2rem)] sm:max-w-5xl"
          data-testid={`${id}-dialog`}
        >
          <DialogHeader>
            <DialogTitle>{label}</DialogTitle>
            <DialogDescription>
              {modalDescription ?? description ?? 'Edit the code and apply to update the node.'}
            </DialogDescription>
          </DialogHeader>
          {templateVariables.length > 0 ? (
            <div className="flex shrink-0 flex-col gap-1" data-testid={`${id}-variables`}>
              <p className="text-[10px] text-muted-foreground leading-snug">
                Variables — click to insert at the cursor, or type {'{{'} for autocomplete.
              </p>
              <div className="flex max-h-20 flex-wrap gap-1 overflow-y-auto">
                {templateVariables.slice(0, 60).map((variable) => (
                  <Button
                    key={variable}
                    type="button"
                    variant="outline"
                    size="xs"
                    className="h-5 px-1 font-mono text-[9px]"
                    title={`Insert ${variable}`}
                    data-testid={`${id}-variable-${variable}`}
                    onClick={() => insertVariable(variable)}
                  >
                    {variable}
                  </Button>
                ))}
              </div>
            </div>
          ) : null}
          <DialogBody className="min-h-0 flex-1 overflow-hidden">
            <div
              className="h-full min-h-0 overflow-hidden rounded-md border bg-background"
              data-testid={`${id}-editor`}
            >
              <MonacoBoundary
                fallback={
                  <Textarea
                    value={draft}
                    placeholder={placeholder}
                    aria-label={label}
                    className="field-sizing-fixed h-full min-h-0 w-full resize-none rounded-none border-0 bg-transparent px-2 py-1.5 font-mono text-xs focus-visible:ring-0"
                    onChange={(event) => {
                      setDraft(event.target.value);
                      setError(null);
                    }}
                  />
                }
              >
                <Editor
                  height="100%"
                  path={path}
                  value={draft}
                  language={language}
                  theme={editorThemeName(theme)}
                  options={{
                    minimap: { enabled: false },
                    scrollBeyondLastLine: false,
                    wordWrap: 'on',
                    automaticLayout: true,
                    fontSize: 13,
                    tabSize: 2,
                    insertSpaces: true,
                    tabCompletion: 'off' as const,
                    folding: true,
                    renderLineHighlight: 'line' as const,
                    padding: { top: 8, bottom: 8 },
                    ariaLabel: label,
                    quickSuggestions: false,
                    suggestOnTriggerCharacters: false,
                  }}
                  loading={
                    <span className="p-2 text-[11px] text-muted-foreground">Loading editor...</span>
                  }
                  beforeMount={defineAppThemes}
                  onMount={handleMount}
                  onChange={(next) => {
                    setDraft(next ?? '');
                    setError(null);
                  }}
                />
              </MonacoBoundary>
            </div>
            {error === null ? null : <FieldError className="text-[11px]">{error}</FieldError>}
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="button" onClick={apply} data-testid={`${id}-apply`}>
              Apply
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </InspectorField>
  );
}

export function PromptCodeField({
  id,
  label,
  value,
  variables,
  description,
  onChange,
}: {
  id: string;
  label: string;
  value: string;
  variables: readonly string[];
  description?: ReactNode;
  onChange: (value: string) => void;
}) {
  return (
    <CodePreviewField
      id={id}
      label={label}
      value={value}
      language="markdown"
      path={`inmemory://workflow/${encodeURIComponent(id)}.md`}
      description={
        description ?? 'Template rendered for this step. Open the editor to work with variables.'
      }
      modalDescription="Edit the prompt template and apply to update the node. Type {{ for variable autocomplete."
      placeholder="Write the prompt…"
      variables={variables}
      onApply={(draft) => {
        if (draft !== value) {
          onChange(draft);
        }
        return null;
      }}
    />
  );
}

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
  placeholder,
  description,
}: CodeInspectorFieldProps) {
  return (
    <CodePreviewField
      id={id}
      label={label}
      value={value}
      language={language}
      path={path}
      placeholder={placeholder}
      description={description}
      onApply={(draft) => {
        if (draft !== value) {
          onChange(draft);
        }
        return null;
      }}
    />
  );
}
