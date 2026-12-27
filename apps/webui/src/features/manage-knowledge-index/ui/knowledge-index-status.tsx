import type {
  KnowledgeIndexStatus as IndexRunStatus,
  KnowledgeIndexState,
  KnowledgeStats,
} from '@harnesys/studio-shared';
import { RefreshCwIcon, XIcon } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useOrgTimeZone } from '@/features/switch-org/org-time-zone';
import { formatClock } from '@/shared/lib/format-clock';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import { Card, CardAction, CardContent, CardHeader, CardTitle } from '@/shared/ui/card';
import { Progress } from '@/shared/ui/progress';
import { StatusDot, type StatusDotTone } from '@/shared/ui/status-dot';

interface KnowledgeIndexStatusProps {
  state: KnowledgeIndexState | undefined;
  stats: KnowledgeStats | undefined;
  disabled?: boolean;
  reindexPending?: boolean;
  cancelPending?: boolean;
  onReindex: () => void;
  onCancel: () => void;
}

export function KnowledgeIndexStatus({
  state,
  stats,
  disabled,
  reindexPending,
  cancelPending,
  onReindex,
  onCancel,
}: KnowledgeIndexStatusProps) {
  const status = state?.status ?? 'idle';
  const running = status === 'running';
  const processed = state?.processed ?? 0;
  const total = state?.total ?? 0;
  const now = useNowTicker(running);
  const elapsed = formatElapsed(state?.startedAt, state?.finishedAt, running, now);
  return (
    <Card size="sm" data-testid="knowledge-index-status">
      <CardHeader>
        <div className="flex items-center gap-2">
          <StatusDot tone={statusTone(status)} label={status} />
          <CardTitle className="capitalize">{status}</CardTitle>
        </div>
        <CardAction>
          {running ? (
            <Button
              variant="ghost"
              size="sm"
              className="text-muted-foreground"
              disabled={disabled || cancelPending}
              onClick={onCancel}
            >
              <XIcon />
              Cancel
            </Button>
          ) : (
            <Button
              variant="ghost"
              size="sm"
              className="text-muted-foreground"
              disabled={disabled || reindexPending}
              onClick={onReindex}
            >
              <RefreshCwIcon />
              Reindex all
            </Button>
          )}
        </CardAction>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <IndexMetaLine state={state} stats={stats} running={running} elapsed={elapsed} />
        <Progress value={progressOf(running, processed, total)} className="w-full" />
        <IndexNotes state={state} running={running} elapsed={elapsed} />
      </CardContent>
    </Card>
  );
}

function useNowTicker(running: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!running) {
      return;
    }
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [running]);
  return now;
}

function progressOf(running: boolean, processed: number, total: number): number {
  if (total > 0) {
    return Math.min(100, Math.round((processed / total) * 100));
  }
  return running ? 0 : 100;
}

interface IndexMetaLineProps {
  state: KnowledgeIndexState | undefined;
  stats: KnowledgeStats | undefined;
  running: boolean;
  elapsed: ElapsedTime | null;
}

function IndexMetaLine({ state, stats, running, elapsed }: IndexMetaLineProps) {
  const processed = state?.processed ?? 0;
  const total = state?.total ?? 0;
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-muted-foreground text-xs">
      <span className="tabular-nums">
        {processed}/{total} processed
      </span>
      {stats ? (
        <Badge
          variant={running ? 'outline' : 'secondary'}
          title={running ? 'Old index — will be rebuilt' : undefined}
        >
          {running ? `old: ${stats.chunkCount} chunks` : `${stats.chunkCount} chunks`}
        </Badge>
      ) : null}
      {state?.phase ? <span className="font-mono">{state.phase}</span> : null}
      {elapsed ? <span className="tabular-nums">{elapsed.label}</span> : null}
    </div>
  );
}

interface IndexNotesProps {
  state: KnowledgeIndexState | undefined;
  running: boolean;
  elapsed: ElapsedTime | null;
}

function IndexNotes({ state, running, elapsed }: IndexNotesProps) {
  const total = state?.total ?? 0;
  const slowVector = running && elapsed !== null && elapsed.rawMs > 20000 && total > 0;
  return (
    <>
      {running && state?.currentUri ? (
        <p className="truncate font-mono text-xs">
          indexing: <span className="font-medium">{state.currentUri}</span>
        </p>
      ) : null}
      {slowVector ? (
        <p className="text-amber-600 text-xs leading-snug">
          Vector indexing calls the embedding model configured for this source. The first batch
          loads the model (local Ollama can take ~20s; later batches are faster with
          keep_alive=10m). Large files are split into many chunks (e.g. 1200 chars / 150 overlap) —
          consider adding the file to .harnesysignore or using the FTS backend. If &gt;2m without
          progress, check server logs.
        </p>
      ) : null}
      {state?.stale && !running ? (
        <p className="text-amber-600 text-xs leading-snug">
          Embed model changed since indexing — vectors are from an older model. Run Reindex all to
          rebuild them; search may skip or reject stale chunks until then.
        </p>
      ) : null}
      {state?.lastError ? (
        <p className="break-all text-destructive text-xs leading-snug">{state.lastError}</p>
      ) : null}
      {!running && state?.finishedAt && state?.startedAt ? (
        <StartedFinishedLine startedAt={state.startedAt} finishedAt={state.finishedAt} />
      ) : null}
    </>
  );
}

function StartedFinishedLine({ startedAt, finishedAt }: { startedAt: string; finishedAt: string }) {
  const timeZone = useOrgTimeZone();
  return (
    <p className="text-muted-foreground text-xs tabular-nums">
      started {formatClock(startedAt, timeZone)} · finished {formatClock(finishedAt, timeZone)}
    </p>
  );
}

function statusTone(status: IndexRunStatus): StatusDotTone {
  if (status === 'running') {
    return 'live';
  }
  if (status === 'error') {
    return 'danger';
  }
  return 'idle';
}

interface ElapsedTime {
  label: string;
  rawMs: number;
}

function formatElapsed(
  startedAt: string | null | undefined,
  finishedAt: string | null | undefined,
  running: boolean,
  now?: number,
): ElapsedTime | null {
  if (!startedAt) {
    return null;
  }
  const start = new Date(startedAt).getTime();
  const end = resolveElapsedEnd(startedAt, finishedAt, running, now);
  if (Number.isNaN(start) || Number.isNaN(end)) {
    return null;
  }
  const ms = Math.max(0, end - start);
  if (ms < 1000) {
    return { label: `${ms}ms`, rawMs: ms };
  }
  const s = Math.floor(ms / 1000);
  if (s < 60) {
    return { label: `${s}s`, rawMs: ms };
  }
  const m = Math.floor(s / 60);
  const rs = s % 60;
  return { label: `${m}m ${rs}s`, rawMs: ms };
}

function resolveElapsedEnd(
  _startedAt: string,
  finishedAt: string | null | undefined,
  running: boolean,
  now?: number,
): number {
  if (running) {
    return now ?? Date.now();
  }
  if (finishedAt) {
    return new Date(finishedAt).getTime();
  }
  return now ?? Date.now();
}
