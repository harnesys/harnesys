import { CheckIcon } from 'lucide-react';
import { useRef, useState } from 'react';
import { Button } from '@/shared/ui/button';
import { Field, FieldDescription, FieldLabel } from '@/shared/ui/field';
import { Popover, PopoverContent, PopoverTrigger } from '@/shared/ui/popover';
import type { ExprSuggestion } from '../model/agent-graph-help';
import type { GraphIssue } from '../model/agent-graph-issues';
import { GraphInput } from './agent-graph-input';
import { IssueList } from './agent-graph-issue-list';

export interface ExprFieldProps {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  help?: string;
  suggestions: ExprSuggestion[];
  issues?: GraphIssue[];
}
export function ExprField({
  id,
  label,
  value,
  onChange,
  placeholder,
  help,
  suggestions,
  issues = [],
}: ExprFieldProps) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const hasError = issues.some((issue) => issue.severity === 'error');
  const pick = (suggestion: ExprSuggestion) => {
    const input = wrapRef.current?.querySelector('input');
    const focused = input != null && document.activeElement === input;
    const start = focused ? (input.selectionStart ?? value.length) : value.length;
    const end = focused ? (input.selectionEnd ?? start) : start;
    onChange(`${value.slice(0, start)}${suggestion.expr}${value.slice(end)}`);
    setOpen(false);
    requestAnimationFrame(() => {
      input?.focus();
      const caret = start + suggestion.expr.length;
      input?.setSelectionRange(caret, caret);
    });
  };
  return (
    <Field data-invalid={hasError || undefined}>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <div ref={wrapRef} className="flex gap-1">
        <GraphInput
          id={id}
          value={value}
          placeholder={placeholder}
          aria-invalid={hasError || undefined}
          className="font-mono"
          onChange={(event) => onChange(event.target.value)}
        />
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger
            render={
              <Button
                type="button"
                variant="outline"
                size="icon-xs"
                className="shrink-0 font-mono"
                aria-label={`Insert variable into ${label}`}
                title="Insert a variable"
              >
                $
              </Button>
            }
          />
          <PopoverContent align="end" side="bottom" className="w-64 p-1.5">
            <p className="mb-1 px-1 text-[10px] text-muted-foreground uppercase tracking-wide">
              Insert variable
            </p>
            <ul className="max-h-64 overflow-y-auto">
              {suggestions.map((suggestion) => (
                <li key={suggestion.expr}>
                  <button
                    type="button"
                    className="flex w-full items-start gap-1.5 rounded-md px-1.5 py-1 text-left hover:bg-accent"
                    onClick={() => pick(suggestion)}
                  >
                    {value.includes(suggestion.expr) ? (
                      <CheckIcon className="mt-0.5 size-3 shrink-0 text-muted-foreground" />
                    ) : (
                      <span className="w-3 shrink-0" />
                    )}
                    <span className="min-w-0">
                      <span className="block font-mono text-[11px]">{suggestion.expr}</span>
                      <span className="block text-[10px] text-muted-foreground leading-snug">
                        {suggestion.description}
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </PopoverContent>
        </Popover>
      </div>
      {help ? (
        <FieldDescription className="text-[10px] leading-snug">{help}</FieldDescription>
      ) : null}
      <IssueList issues={issues} />
    </Field>
  );
}
