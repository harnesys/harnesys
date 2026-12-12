import type { RoadmapTickSlice, RoadmapTicks } from '../../model/roadmap-ticks';
import type { RoadmapRulerZoom } from './use-roadmap-zoom';

const RULER_TITLE = 'Drag up/down to zoom the timeline';

export function RoadmapHeader({
  ticks,
  slice,
  pxPerDay,
  todayInRange,
  listWidth,
  ruler,
}: {
  ticks: RoadmapTicks;
  slice: RoadmapTickSlice;
  pxPerDay: number;
  todayInRange: boolean;
  listWidth: number;
  ruler: RoadmapRulerZoom;
}) {
  return (
    <div
      className="sticky top-0 z-30 bg-background"
      style={ruler.active ? { touchAction: 'none' } : undefined}
      onPointerDown={ruler.onPointerDown}
      onPointerMove={ruler.onPointerMove}
      onPointerUp={ruler.onPointerUp}
      onPointerCancel={ruler.onPointerCancel}
    >
      <div className="flex h-5 border-b">
        {listWidth > 0 ? (
          <div
            data-roadmap-corner
            className="sticky left-0 z-40 shrink-0 border-r bg-background"
            style={{ width: listWidth }}
          />
        ) : null}
        {ticks.band.map((tick) => (
          <div
            key={`band-${tick.index}`}
            className="shrink-0 cursor-ns-resize select-none truncate border-r px-1 text-[10px] text-muted-foreground leading-5"
            style={{ width: tick.width * pxPerDay }}
            title={RULER_TITLE}
          >
            {tick.label}
          </div>
        ))}
      </div>
      <div className="flex h-8 border-b">
        {listWidth > 0 ? (
          <div
            data-roadmap-corner
            className="sticky left-0 z-40 flex shrink-0 select-none items-center gap-1.5 border-r bg-background px-2"
            style={{ width: listWidth }}
          >
            {todayInRange ? (
              <span className="rounded bg-destructive/10 px-1.5 py-0.5 font-medium text-[10px] text-destructive">
                Today
              </span>
            ) : null}
            <span className="text-[10px] text-muted-foreground uppercase tracking-wide">
              Issues
            </span>
          </div>
        ) : null}
        {slice.lead > 0 ? (
          <div className="shrink-0" style={{ width: slice.lead * pxPerDay }} />
        ) : null}
        {slice.items.map((tick) => (
          <div
            key={`tick-${tick.index}`}
            className="flex shrink-0 cursor-ns-resize select-none items-center justify-center overflow-hidden border-r text-[10px] text-muted-foreground tabular-nums"
            style={{ width: tick.width * pxPerDay }}
            title={RULER_TITLE}
          >
            {tick.label}
          </div>
        ))}
        {slice.trail > 0 ? (
          <div className="shrink-0" style={{ width: slice.trail * pxPerDay }} />
        ) : null}
      </div>
    </div>
  );
}
