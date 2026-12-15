import { SquareTerminalIcon } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { cn } from '@/shared/lib/utils';
import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';
import { ScrollArea } from '@/shared/ui/scroll-area';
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

function logLevelDotClass(level: PreviewConsoleLevel): string {
  if (level === 'error') {
    return 'bg-destructive';
  }
  if (level === 'warn') {
    return 'bg-amber-500';
  }
  if (level === 'result') {
    return 'bg-status-ok';
  }
  if (level === 'debug') {
    return 'bg-muted-foreground/30';
  }
  return 'bg-muted-foreground/50';
}

export function PreviewConsolePanel({
  logs,
  onEvaluate,
  onClear,
}: {
  logs: PreviewConsoleEntry[];
  onEvaluate: (code: string) => void;
  onClear: () => void;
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
      className="flex h-full min-h-0 flex-1 flex-col bg-background"
      data-testid="preview-console-panel"
    >
      <header className="flex h-11 shrink-0 items-center gap-2 border-border/60 border-b px-3">
        <SquareTerminalIcon className="size-3.5 text-muted-foreground" aria-hidden="true" />
        <span className="font-medium text-[13px]">Console</span>
        <span
          className="rounded-md bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground tabular-nums"
          data-testid="preview-console-count"
        >
          {logs.length}
        </span>
        <Button
          type="button"
          variant="ghost"
          size="xs"
          className="ml-auto text-muted-foreground"
          data-testid="preview-console-clear"
          onClick={onClear}
        >
          Clear
        </Button>
      </header>
      <ScrollArea className="min-h-0 flex-1">
        <div className="flex min-h-full flex-col px-1.5 py-2" data-testid="preview-console-logs">
          {logs.length === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-1.5 px-6 text-center">
              <SquareTerminalIcon className="size-5 text-muted-foreground/40" aria-hidden="true" />
              <p className="text-muted-foreground text-xs">No console output yet.</p>
            </div>
          ) : (
            logs.map((entry) => (
              <div
                key={entry.id}
                data-testid="preview-console-log"
                data-level={entry.level}
                className="flex items-start gap-2 rounded-md px-2 py-1 hover:bg-muted/40"
              >
                <span
                  className={cn(
                    'mt-[5px] size-1.5 shrink-0 rounded-full',
                    logLevelDotClass(entry.level),
                  )}
                  aria-hidden="true"
                />
                <span
                  className={cn(
                    'min-w-0 flex-1 whitespace-pre-wrap break-words font-mono text-[11px] leading-4',
                    logLevelClass(entry.level),
                  )}
                >
                  {entry.text}
                </span>
              </div>
            ))
          )}
        </div>
      </ScrollArea>
      <form
        className="shrink-0 border-border/60 border-t p-2.5"
        data-testid="preview-console-form"
        onSubmit={handleSubmit}
      >
        <div className="flex h-8 items-center gap-2 rounded-lg border border-border bg-muted/30 px-2 focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/30">
          <span
            className="select-none font-mono text-[11px] text-muted-foreground"
            aria-hidden="true"
          >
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
            className="h-7 border-0 bg-transparent px-0 font-mono text-[11px] shadow-none focus-visible:ring-0 dark:bg-transparent"
            onChange={(event) => setExpression(event.currentTarget.value)}
          />
        </div>
      </form>
    </section>
  );
}
