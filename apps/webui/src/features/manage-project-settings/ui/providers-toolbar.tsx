import { DownloadIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { Button } from '@/shared/ui/button';
import { SettingsFilterCount, SettingsSearch, SettingsToolbar } from '@/shared/ui/settings-page';
import { Tabs, TabsList, TabsTrigger } from '@/shared/ui/tabs';

const PROVIDER_FILTERS = ['all', 'enabled', 'disabled'] as const;
export type ProviderFilter = (typeof PROVIDER_FILTERS)[number];

const FILTER_LABELS: Record<ProviderFilter, string> = {
  all: 'All',
  enabled: 'Enabled',
  disabled: 'Disabled',
};

interface ProvidersToolbarProps {
  search: string;
  onSearchChange: (value: string) => void;
  filter: ProviderFilter;
  onFilterChange: (filter: ProviderFilter) => void;
  counts: Record<ProviderFilter, number>;
  exporting: boolean;
  exportDisabled: boolean;
  onExport: () => void;
  actions?: ReactNode;
}

export function ProvidersToolbar({
  search,
  onSearchChange,
  filter,
  onFilterChange,
  counts,
  exporting,
  exportDisabled,
  onExport,
  actions,
}: ProvidersToolbarProps) {
  return (
    <SettingsToolbar>
      <SettingsSearch
        value={search}
        onValueChange={onSearchChange}
        placeholder="Search providers or drivers"
        ariaLabel="Search providers"
      />
      <Tabs
        value={filter}
        onValueChange={(value) => {
          if (PROVIDER_FILTERS.some((item) => item === value)) {
            onFilterChange(value);
          }
        }}
      >
        <TabsList aria-label="Filter providers by status">
          {PROVIDER_FILTERS.map((value) => (
            <TabsTrigger key={value} value={value}>
              {FILTER_LABELS[value]}
              <SettingsFilterCount value={counts[value]} />
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
      <div className="ml-auto flex flex-wrap items-center gap-2">
        <Button
          variant="ghost"
          size="sm"
          className="text-muted-foreground"
          data-testid="providers-export"
          disabled={exporting || exportDisabled}
          onClick={onExport}
        >
          <DownloadIcon />
          Export
        </Button>
        {actions}
      </div>
    </SettingsToolbar>
  );
}
