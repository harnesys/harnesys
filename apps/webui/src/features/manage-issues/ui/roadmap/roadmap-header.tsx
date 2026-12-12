import type { PointerEvent as ReactPointerEvent } from 'react';
import type { RoadmapBandSlice, RoadmapTickSlice } from '../../model/roadmap-ticks';
import type { RoadmapRulerZoom } from './use-roadmap-zoom';

const RULER_TITLE = 'Drag up/down to zoom the timeline';
const RULER_CORNER_SELECTOR = '[data-roadmap-corner]';

export function RoadmapHeader({
  band,
  slice,
  pxPerDay,
  todayInRange,
  listWidth,
  ruler,
  onFit,
}: {
  band: RoadmapBandSlice;
  slice: RoadmapTickSlice;
  pxPerDay: number;
  todayInRange: boolean;
  listWidth: number;
  ruler: RoadmapRulerZoom;
  onFit: () => void;
}) {
  const handlePointerDown = (event: ReactPointerEvent<HTMLElement>) => {
    if (event.button !== 0) {
      return;
    }
    const target = event.target;
    if (target instanceof Element && target.closest(RULER_CORNER_SELECTOR) !== null) {
      return;
    }
    if (!ruler.begin(event.clientX, event.clientY, event.pointerId)) {
      return;
    }
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLElement>) => {
    event.preventDefault();
    ruler.move(event.clientY, event.pointerId);
  };

  const handlePointerUp = (event: ReactPointerEvent<HTMLElement>) => {
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    ruler.end(event.clientY, event.pointerId);
  };

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: the ruler is a drag surface for zoom, not a control
    <div
      className="sticky top-0 z-30 touch-none bg-background"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={(event) => ruler.cancel(event.pointerId)}
      onDoubleClick={onFit}
    >
      <div className="flex h-5 border-b">
        {listWidth > 0 ? (
          <div
            data-roadmap-corner
            className="sticky left-0 z-40 shrink-0 border-r bg-background"
            style={{ width: listWidth }}
          />
        ) : null}
        <div className="flex shrink-0">
          {band.lead > 0 ? (
            <div className="shrink-0" style={{ width: band.lead * pxPerDay }} />
          ) : null}
          {band.items.map((tick) => (
            <div
              key={`band-${tick.index}`}
              className="shrink-0 cursor-ns-resize select-none truncate border-r px-1 text-[10px] text-muted-foreground leading-5"
              style={{ width: tick.width * pxPerDay }}
              title={RULER_TITLE}
            >
              {tick.label}
            </div>
          ))}
          {band.trail > 0 ? (
            <div className="shrink-0" style={{ width: band.trail * pxPerDay }} />
          ) : null}
        </div>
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
        <div className="flex shrink-0">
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
    </div>
  );
}
