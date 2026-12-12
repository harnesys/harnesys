import {
  CalendarDaysIcon,
  Maximize2Icon,
  PanelLeftCloseIcon,
  PanelLeftOpenIcon,
} from 'lucide-react';
import { Button } from '@/shared/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/shared/ui/select';
import { Switch } from '@/shared/ui/switch';
import { ToggleGroup, ToggleGroupItem } from '@/shared/ui/toggle-group';
import {
  ROADMAP_ZOOM_PRESETS,
  type RoadmapGroupBy,
  type RoadmapSettings,
  tickKindFor,
} from '../../model/roadmap-time';

const GROUP_OPTIONS: { value: RoadmapGroupBy; label: string }[] = [
  { value: 'none', label: 'None' },
  { value: 'status', label: 'Status' },
  { value: 'assignee', label: 'Assignee' },
  { value: 'tree', label: 'Tree' },
];

function readGroupBy(value: string): RoadmapGroupBy | null {
  return value === 'none' || value === 'status' || value === 'assignee' || value === 'tree'
    ? value
    : null;
}

export function RoadmapToolbar({
  settings,
  pxPerDay,
  scheduled,
  overdue,
  unscheduled,
  onSettingsChange,
  onZoomPreset,
  onFit,
  onToday,
}: {
  settings: RoadmapSettings;
  pxPerDay: number;
  scheduled: number;
  overdue: number;
  unscheduled: number;
  onSettingsChange: (patch: Partial<RoadmapSettings>) => void;
  onZoomPreset: (pxPerDay: number) => void;
  onFit: () => void;
  onToday: () => void;
}) {
  const listLabel = settings.listOpen ? 'Hide issue list' : 'Show issue list';
  return (
    <div className="flex shrink-0 flex-wrap items-center gap-2 border-b px-3 py-2">
      <ToggleGroup
        size="sm"
        variant="segment"
        value={[tickKindFor(pxPerDay)]}
        onValueChange={(value) => {
          const preset = ROADMAP_ZOOM_PRESETS.find((option) => option.id === value[0]);
          if (preset !== undefined) {
            onZoomPreset(preset.pxPerDay);
          }
        }}
        aria-label="Roadmap zoom"
      >
        {ROADMAP_ZOOM_PRESETS.map((option) => (
          <ToggleGroupItem
            key={option.id}
            value={option.id}
            data-testid={`roadmap-zoom-${option.id}`}
          >
            {option.label}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
      <Button
        size="sm"
        variant="outline"
        className="gap-1.5"
        data-testid="roadmap-today"
        title="Scroll the timeline back to today"
        onClick={onToday}
      >
        <CalendarDaysIcon className="size-3.5" />
        Today
      </Button>
      <Button
        size="sm"
        variant="outline"
        className="gap-1.5"
        data-testid="roadmap-fit"
        title="Zoom to fit the scheduled issues"
        onClick={onFit}
      >
        <Maximize2Icon className="size-3.5" />
        Fit
      </Button>
      <Button
        size="sm"
        variant="outline"
        className="w-8 px-0"
        data-testid="roadmap-list-toggle"
        title={listLabel}
        aria-label={listLabel}
        onClick={() => onSettingsChange({ listOpen: !settings.listOpen })}
      >
        {settings.listOpen ? (
          <PanelLeftCloseIcon className="size-3.5" />
        ) : (
          <PanelLeftOpenIcon className="size-3.5" />
        )}
      </Button>
      <span className="flex items-center gap-1.5 text-muted-foreground text-xs">
        Group by
        <Select
          items={GROUP_OPTIONS}
          value={settings.groupBy}
          onValueChange={(value) => {
            const groupBy = typeof value === 'string' ? readGroupBy(value) : null;
            if (groupBy !== null) {
              onSettingsChange({ groupBy });
            }
          }}
        >
          <SelectTrigger size="sm" className="w-28" data-testid="roadmap-group">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {GROUP_OPTIONS.map((option) => (
              <SelectItem key={option.value} value={option.value}>
                {option.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </span>
      <span className="flex items-center gap-1.5 text-muted-foreground text-xs">
        <Switch
          size="sm"
          checked={settings.showFinished}
          aria-label="Show finished issues"
          data-testid="roadmap-show-finished"
          onCheckedChange={(next) => onSettingsChange({ showFinished: next === true })}
        />
        Show finished
      </span>
      <span className="flex items-center gap-1.5 text-muted-foreground text-xs">
        <Switch
          size="sm"
          checked={settings.showLinks}
          aria-label="Show dependencies"
          title="Arrows point from a blocker to the issue it blocks"
          data-testid="roadmap-show-links"
          onCheckedChange={(next) => onSettingsChange({ showLinks: next === true })}
        />
        Dependencies
      </span>
      <span className="ml-auto text-muted-foreground text-xs" data-testid="roadmap-summary">
        {scheduled} scheduled · {overdue} overdue · {unscheduled} unscheduled
      </span>
    </div>
  );
}
