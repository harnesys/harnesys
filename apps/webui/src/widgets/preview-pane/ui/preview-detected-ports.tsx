import { GlobeIcon, RefreshCwIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import type { PreviewListeningPort } from '@/shared/api/previews';
import { Button } from '@/shared/ui/button';
import { Spinner } from '@/shared/ui/spinner';

export function PreviewDetectedPorts({
  ports,
  loading,
  error,
  activePort,
  onRefresh,
  onSelect,
}: {
  ports: PreviewListeningPort[];
  loading: boolean;
  error: boolean;
  activePort: number | null;
  onRefresh: () => void;
  onSelect: (port: number) => void;
}) {
  let body: ReactNode;
  if (error) {
    body = (
      <div
        className="flex items-center justify-between gap-2 rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-destructive text-xs"
        role="alert"
      >
        <span>Could not load running servers.</span>
        <Button type="button" variant="ghost" size="xs" onClick={onRefresh} disabled={loading}>
          Retry
        </Button>
      </div>
    );
  } else if (loading && ports.length === 0) {
    body = (
      <div className="flex items-center gap-2 rounded-lg border border-border/70 bg-muted/30 px-3 py-2 text-muted-foreground text-xs">
        <Spinner className="size-3.5" />
        <span>Looking for running servers…</span>
      </div>
    );
  } else if (ports.length === 0) {
    body = (
      <p className="rounded-lg border border-border/70 border-dashed px-3 py-2 text-muted-foreground text-xs">
        No dev servers detected. Start one in a terminal.
      </p>
    );
  } else {
    body = (
      <ul className="flex max-h-48 flex-col gap-1 overflow-y-auto">
        {ports.map((entry) => {
          const active = activePort === entry.port;
          const meta = [entry.command, entry.pid !== null ? `pid ${entry.pid}` : null]
            .filter(Boolean)
            .join(' · ');
          return (
            <li key={entry.port}>
              <button
                type="button"
                data-testid={`preview-port-option-${entry.port}`}
                aria-current={active ? 'true' : undefined}
                onClick={() => onSelect(entry.port)}
                className="flex w-full items-center gap-2.5 rounded-lg border border-transparent px-2.5 py-1.5 text-left transition-colors hover:border-border/70 hover:bg-muted/50 focus-visible:border-ring focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50 aria-[current=true]:border-border/70 aria-[current=true]:bg-muted/40"
              >
                <span className="flex size-7 shrink-0 items-center justify-center rounded-md border border-border/70 bg-muted/60 text-muted-foreground">
                  <GlobeIcon className="size-3.5" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-mono text-foreground text-xs">
                    localhost:{entry.port}
                  </span>
                  {meta ? (
                    <span className="block truncate text-[11px] text-muted-foreground">{meta}</span>
                  ) : null}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    );
  }
  return (
    <section className="flex flex-col gap-2" data-testid="preview-ports-section">
      <div className="flex items-center justify-between gap-2">
        <span className="font-medium text-muted-foreground text-xs uppercase tracking-wide">
          Running servers
        </span>
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          title="Refresh running servers"
          aria-label="Refresh running servers"
          data-testid="preview-ports-refresh"
          disabled={loading}
          onClick={onRefresh}
        >
          <RefreshCwIcon className={loading ? 'animate-spin' : undefined} />
        </Button>
      </div>
      {body}
    </section>
  );
}
