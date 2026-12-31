import { ToggleGroup, ToggleGroupItem } from '@/shared/ui/toggle-group';
import type { DetailTab } from './workflow-detail-helpers';

export function WorkflowViewSwitcher({
  tab,
  onTabChange,
}: {
  tab: DetailTab;
  onTabChange: (tab: DetailTab) => void;
}) {
  return (
    <ToggleGroup
      variant="segment"
      size="sm"
      aria-label="Workflow view"
      className="h-5 p-0 data-[variant=segment]:h-5 data-[variant=segment]:p-0"
      value={[tab]}
      onValueChange={(value) => {
        const next = value[0];
        if (next === 'graph' || next === 'runs' || next === 'settings') {
          onTabChange(next);
        }
      }}
    >
      <ToggleGroupItem
        value="graph"
        className="min-w-11 px-1.5 text-[11px]"
        data-testid="workflow-tab-graph"
      >
        Graph
      </ToggleGroupItem>
      <ToggleGroupItem
        value="runs"
        className="min-w-11 px-1.5 text-[11px]"
        data-testid="workflow-tab-runs"
      >
        Runs
      </ToggleGroupItem>
      <ToggleGroupItem
        value="settings"
        className="min-w-14 px-1.5 text-[11px]"
        data-testid="workflow-tab-settings"
      >
        Settings
      </ToggleGroupItem>
    </ToggleGroup>
  );
}
