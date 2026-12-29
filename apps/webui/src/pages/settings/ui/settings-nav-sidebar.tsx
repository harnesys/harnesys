import { ArrowLeftIcon } from 'lucide-react';
import { Link } from 'react-router';
import { studioPath } from '@/shared/config/routes';
import { WINDOW_SETTINGS_GROUPS } from '@/shared/config/settings-nav';
import { SettingsNav } from '@/widgets/settings-nav/settings-nav';
import type { SettingsSearchMatch } from '@/widgets/settings-nav/settings-search-engine';
import { SettingsNavSearch } from './settings-search';

export function SettingsNavSidebar({
  orgId,
  active,
  query,
  matches,
  onQueryChange,
  onSelect,
}: {
  orgId: string;
  active: string;
  query: string;
  matches: Record<string, SettingsSearchMatch>;
  onQueryChange: (query: string) => void;
  onSelect: (id: string) => void;
}) {
  return (
    <aside className="hidden h-full w-56 shrink-0 flex-col border-r bg-sidebar md:flex">
      <div className="settings-nav-header flex h-12 items-center px-2" data-window-drag-region="">
        <Link
          to={studioPath.desk(orgId)}
          data-testid="settings-back"
          className="flex h-7 w-full items-center gap-2 rounded-md px-2.5 text-muted-foreground text-sm transition-colors hover:bg-sidebar-accent/70 hover:text-sidebar-foreground"
        >
          <ArrowLeftIcon className="size-3.5 shrink-0" />
          Back to desk
        </Link>
      </div>
      <SettingsNavSearch value={query} onValueChange={onQueryChange} />
      <div className="min-h-0 flex-1">
        <SettingsNav
          groups={WINDOW_SETTINGS_GROUPS}
          active={active}
          query={query}
          matches={matches}
          onSelect={onSelect}
        />
      </div>
    </aside>
  );
}
