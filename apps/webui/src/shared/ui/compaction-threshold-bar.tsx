import { formatTokenCount } from '@/shared/lib/format-tokens';
import { cn } from '@/shared/lib/utils';

export interface CompactionThresholdBarProps {
  window: number;
  used?: number;
  auto?: boolean;
  threshold?: number;
  preNote?: number | null;
  protect?: number;
  reserve?: number;
  exhausted?: boolean;
  legend?: boolean;
  className?: string;
  testId?: string;
}

export function CompactionThresholdBar({
  window,
  used,
  auto = true,
  threshold,
  preNote,
  protect = 0,
  reserve = 0,
  exhausted = false,
  legend = false,
  className,
  testId = 'compaction-threshold-bar',
}: CompactionThresholdBarProps) {
  const hasWindow = window > 0;
  const active = hasWindow && !exhausted;
  const usable = Math.max(0, window - reserve);
  const bandEnd =
    active && auto && threshold !== undefined && threshold > 0
      ? Math.min(threshold, usable)
      : usable;
  const protectStart = Math.max(0, bandEnd - protect);
  const protectWidth = active ? Math.max(0, bandEnd - protectStart) : 0;
  const fireRatio = ratioOf(active && auto ? threshold : undefined, window);
  const preNoteRatio = ratioOf(active && auto ? (preNote ?? undefined) : undefined, window);
  const label = barLabel({ window, auto, threshold, preNote, protect, reserve, exhausted });
  return (
    <div className="min-w-0" data-testid={testId}>
      <div
        role="img"
        aria-label={label}
        title={label}
        className={cn('relative h-1.5 w-full overflow-hidden rounded-full bg-muted', className)}
      >
        {used !== undefined && used > 0 && hasWindow ? (
          <div
            className="absolute inset-y-0 left-0 bg-live"
            style={{ width: `${Math.max(ratioOf(used, window) * 100, 2)}%` }}
          />
        ) : null}
        {protectWidth > 0 ? (
          <div
            className="absolute inset-y-0 bg-status-info/30"
            style={{
              left: `${ratioOf(protectStart, window) * 100}%`,
              width: `${ratioOf(protectWidth, window) * 100}%`,
            }}
            title={`Protected tail ${formatTokenCount(protectWidth)} tok`}
          />
        ) : null}
        {reserve > 0 ? (
          <div
            className="absolute inset-y-0 right-0 bg-muted-foreground/20"
            style={{ width: `${ratioOf(reserve, window) * 100}%` }}
            title={`Reply reserve ${formatTokenCount(reserve)} tok`}
          />
        ) : null}
        {preNoteRatio > 0 ? (
          <div
            className="absolute inset-y-0 w-px bg-status-info"
            style={{ left: `${preNoteRatio * 100}%` }}
            title={`Pre-compaction note ${formatTokenCount(preNote ?? 0)} tok`}
          />
        ) : null}
        {fireRatio > 0 ? (
          <div
            className="absolute inset-y-0 w-0.5 -translate-x-1/2 bg-foreground"
            style={{ left: `${fireRatio * 100}%` }}
            title={`Auto compaction fires at ${formatTokenCount(threshold ?? 0)} tok`}
          />
        ) : null}
      </div>
      {legend ? (
        <CompactionThresholdLegend
          auto={auto}
          threshold={threshold}
          preNote={preNote}
          protect={protect}
          reserve={reserve}
          exhausted={exhausted}
        />
      ) : null}
    </div>
  );
}

function CompactionThresholdLegend({
  auto,
  threshold,
  preNote,
  protect,
  reserve,
  exhausted,
}: {
  auto: boolean;
  threshold?: number;
  preNote?: number | null;
  protect: number;
  reserve: number;
  exhausted: boolean;
}) {
  if (exhausted) {
    return (
      <p className="mt-1.5 font-mono text-[10px] text-destructive">
        reply reserve covers the whole context; compaction cannot run
      </p>
    );
  }
  return (
    <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[10px] text-muted-foreground">
      {auto && threshold !== undefined && threshold > 0 ? (
        <LegendItem color="bg-foreground" text={`fires ${formatTokenCount(threshold)}`} />
      ) : (
        <LegendItem color="bg-muted-foreground/40" text="manual only" />
      )}
      {auto && preNote ? (
        <LegendItem color="bg-status-info" text={`note ${formatTokenCount(preNote)}`} />
      ) : null}
      {protect > 0 ? (
        <LegendItem color="bg-status-info/40" text={`tail ${formatTokenCount(protect)}`} />
      ) : null}
      {reserve > 0 ? (
        <LegendItem color="bg-muted-foreground/30" text={`reserve ${formatTokenCount(reserve)}`} />
      ) : null}
    </div>
  );
}

function LegendItem({ color, text }: { color: string; text: string }) {
  return (
    <span className="inline-flex items-center gap-1">
      <span className={cn('size-1.5 rounded-full', color)} />
      {text}
    </span>
  );
}

function barLabel({
  window,
  auto,
  threshold,
  preNote,
  protect,
  reserve,
  exhausted,
}: {
  window: number;
  auto: boolean;
  threshold?: number;
  preNote?: number | null;
  protect: number;
  reserve: number;
  exhausted: boolean;
}): string {
  if (window <= 0) {
    return 'Context window unknown';
  }
  const parts = [`Context window ${formatTokenCount(window)} tok`];
  if (exhausted) {
    return `${parts[0]}: reply reserve covers the whole window`;
  }
  if (auto && threshold !== undefined && threshold > 0) {
    parts.push(`auto compaction at ${formatTokenCount(threshold)} tok`);
    if (preNote) {
      parts.push(`note at ${formatTokenCount(preNote)} tok`);
    }
  } else {
    parts.push('manual compaction only');
  }
  if (protect > 0) {
    parts.push(`protected tail ${formatTokenCount(protect)} tok`);
  }
  if (reserve > 0) {
    parts.push(`reply reserve ${formatTokenCount(reserve)} tok`);
  }
  return parts.join(', ');
}

function ratioOf(value: number | undefined, window: number): number {
  if (!window || window <= 0 || value === undefined || !Number.isFinite(value)) {
    return 0;
  }
  return Math.min(1, Math.max(0, value / window));
}
