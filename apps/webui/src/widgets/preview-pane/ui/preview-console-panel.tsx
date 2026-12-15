import { XIcon } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { cn } from '@/shared/lib/utils';
import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';
import type { PreviewConsoleEntry, PreviewConsoleLevel } from '../model/preview-bridge';

function logLevelClass(level: PreviewConsoleLevel): string {
  if (level === 'error') {
    return 'text-destructive';
  }
  if (level === 'warn') {
    return 'text-amber-600 dark:text-amber-400';
  }
  if (level === 'result') {
    return 'text-status-ok';
  }
  return 'text-muted-foreground';
}

export function PreviewConsolePanel({
  logs,
  onEvaluate,
  onClear,
  onClose,
}: {
  logs: PreviewConsoleEntry[];
  onEvaluate: (code: string) => void;
  onClear: () => void;
  onClose: () => void;
}) {
  const [expression, setExpression] = useState('');
  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = expression.trim();
    if (!trimmed) {
      return;
    }
    onEvaluate(trimmed);
    setExpression('');
  };
  return (
    <section
      className="flex h-48 shrink-0 flex-col border-t bg-background"
      data-testid="preview-console-panel"
    >
      <header className="flex h-7 shrink-0 items-center gap-2 border-border/60 border-b px-2">
        <span className="font-medium text-xs">Console</span>
        <span
          className="font-mono text-[11px] text-muted-foreground"
          data-testid="preview-console-count"
        >
          {logs.length}
        </span>
        <div className="ml-auto flex items-center gap-0.5">
          <Button
            type="button"
            variant="ghost"
            size="xs"
            data-testid="preview-console-clear"
            onClick={onClear}
          >
            Clear
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label="Close console"
            title="Close console"
            data-testid="preview-console-close"
            onClick={onClose}
          >
            <XIcon className="size-3.5" aria-hidden="true" />
          </Button>
        </div>
      </header>
      <div
        className="min-h-0 flex-1 overflow-auto px-2 py-1 font-mono text-[11px] leading-4"
        data-testid="preview-console-logs"
      >
        {logs.length === 0 ? (
          <div className="py-2 text-muted-foreground">No console output yet.</div>
        ) : (
          logs.map((entry) => (
            <div
              key={entry.id}
              data-testid="preview-console-log"
              data-level={entry.level}
              className={cn(
                'whitespace-pre-wrap break-words py-0.5 font-mono text-[11px] leading-4',
                logLevelClass(entry.level),
              )}
            >
              {entry.text}
            </div>
          ))
        )}
      </div>
      <form
        className="flex shrink-0 items-center gap-1.5 border-border/60 border-t px-2 py-1"
        data-testid="preview-console-form"
        onSubmit={handleSubmit}
      >
        <span className="font-mono text-[11px] text-muted-foreground" aria-hidden="true">
          &gt;
        </span>
        <Input
          type="text"
          value={expression}
          placeholder="Evaluate expression in page"
          aria-label="Evaluate expression in page"
          spellCheck={false}
          autoComplete="off"
          data-testid="preview-console-input"
          className="h-6 border-0 bg-transparent px-0 font-mono text-[11px] focus-visible:ring-0 dark:bg-transparent"
          onChange={(event) => setExpression(event.currentTarget.value)}
        />
      </form>
    </section>
  );
}
