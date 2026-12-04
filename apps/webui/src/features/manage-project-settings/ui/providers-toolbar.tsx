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
}

export function ProvidersToolbar({
  search,
  onSearchChange,
  filter,
  onFilterChange,
  counts,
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
        className="ml-auto"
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
    </SettingsToolbar>
  );
}
