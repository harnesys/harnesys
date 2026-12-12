import { CalendarDaysIcon } from 'lucide-react';
import { Button } from '@/shared/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/shared/ui/select';
import { Switch } from '@/shared/ui/switch';
import { ToggleGroup, ToggleGroupItem } from '@/shared/ui/toggle-group';
import type { RoadmapGroupBy, RoadmapSettings, RoadmapZoom } from '../../model/roadmap-time';

const ZOOM_OPTIONS: { value: RoadmapZoom; label: string }[] = [
  { value: 'day', label: 'Day' },
  { value: 'week', label: 'Week' },
  { value: 'month', label: 'Month' },
  { value: 'quarter', label: 'Quarter' },
];

const GROUP_OPTIONS: { value: RoadmapGroupBy; label: string }[] = [
  { value: 'none', label: 'None' },
  { value: 'status', label: 'Status' },
  { value: 'assignee', label: 'Assignee' },
  { value: 'tree', label: 'Tree' },
];

function readZoom(value: string): RoadmapZoom | null {
  return value === 'day' || value === 'week' || value === 'month' || value === 'quarter'
    ? value
    : null;
}

function readGroupBy(value: string): RoadmapGroupBy | null {
  return value === 'none' || value === 'status' || value === 'assignee' || value === 'tree'
    ? value
    : null;
}

export function RoadmapToolbar({
  settings,
  scheduled,
  overdue,
  unscheduled,
  onSettingsChange,
  onToday,
}: {
  settings: RoadmapSettings;
  scheduled: number;
  overdue: number;
  unscheduled: number;
  onSettingsChange: (patch: Partial<RoadmapSettings>) => void;
  onToday: () => void;
}) {
  return (
    <div className="flex shrink-0 flex-wrap items-center gap-2 border-b px-3 py-2">
      <ToggleGroup
        size="sm"
        variant="segment"
        value={[settings.zoom]}
        onValueChange={(value) => {
          const zoom = value[0] === undefined ? null : readZoom(value[0]);
          if (zoom !== null) {
            onSettingsChange({ zoom });
          }
        }}
        aria-label="Roadmap zoom"
      >
        {ZOOM_OPTIONS.map((option) => (
          <ToggleGroupItem
            key={option.value}
            value={option.value}
            data-testid={`roadmap-zoom-${option.value}`}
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
