import { SectionTitle } from './board-flow-panel-bits';

function LegendItem({
  color,
  label,
  dashed = true,
}: {
  color?: string;
  label: string;
  dashed?: boolean;
}) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-border/60 bg-background/50 px-2 py-0.5 text-[10px] text-muted-foreground">
      <span
        aria-hidden="true"
        className={
          dashed ? 'inline-block w-5 border-t border-dashed' : 'inline-block h-2 w-2 rounded-full'
        }
        style={color === undefined ? undefined : { borderColor: color, backgroundColor: color }}
      />
      {label}
    </span>
  );
}

export function FlowLegend() {
  return (
    <div className="flex flex-col gap-1.5 rounded-lg border border-border/60 bg-muted/20 p-2.5">
      <SectionTitle>Canvas legend</SectionTitle>
      <div className="flex flex-wrap gap-1.5">
        <LegendItem color="var(--flow-edge-success)" label="Completed" />
        <LegendItem color="var(--flow-edge-failure)" label="Failures" />
        <LegendItem color="var(--flow-edge-mixed)" label="Mixed outcomes" />
        <LegendItem color="var(--muted-foreground)" label="Retry in place" />
        <LegendItem color="var(--muted-foreground)" label="Disabled" />
      </div>
      <p className="text-[10px] text-muted-foreground/70 leading-snug">
        Short dashes retry in place; edge labels show outcomes, verdict branch and attempts bound.
        Click an edge to edit its rule.
      </p>
    </div>
  );
}
