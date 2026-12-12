import { ROADMAP_LEFT_WIDTH, type RoadmapTicks } from '../../model/roadmap-time';

export function RoadmapHeader({
  ticks,
  pxPerDay,
  todayInRange,
}: {
  ticks: RoadmapTicks;
  pxPerDay: number;
  todayInRange: boolean;
}) {
  return (
    <div className="sticky top-0 z-30 bg-background">
      <div className="flex h-5 border-b">
        <div
          className="sticky left-0 z-40 shrink-0 border-r bg-background"
          style={{ width: ROADMAP_LEFT_WIDTH }}
        />
        {ticks.band.map((tick) => (
          <div
            key={`band-${tick.index}`}
            className="shrink-0 truncate border-r px-1 text-[10px] text-muted-foreground leading-5"
            style={{ width: tick.width * pxPerDay }}
          >
            {tick.label}
          </div>
        ))}
      </div>
      <div className="flex h-8 border-b">
        <div
          className="sticky left-0 z-40 flex shrink-0 items-center gap-1.5 border-r bg-background px-2"
          style={{ width: ROADMAP_LEFT_WIDTH }}
        >
          {todayInRange ? (
            <span className="rounded bg-destructive/10 px-1.5 py-0.5 font-medium text-[10px] text-destructive">
              Today
            </span>
          ) : null}
          <span className="text-[10px] text-muted-foreground uppercase tracking-wide">Issues</span>
        </div>
        {ticks.ticks.map((tick) => (
          <div
            key={`tick-${tick.index}`}
            className="flex shrink-0 items-center justify-center border-r text-[10px] text-muted-foreground tabular-nums"
            style={{ width: tick.width * pxPerDay }}
          >
            {tick.label}
          </div>
        ))}
      </div>
    </div>
  );
}
