import { ArrowLeftIcon, XIcon } from 'lucide-react';
import { Link } from 'react-router';
import { studioPath } from '@/shared/config/routes';
import { WINDOW_SETTINGS_GROUPS } from '@/shared/config/settings-nav';
import { Button } from '@/shared/ui/button';
import { Sheet, SheetContent } from '@/shared/ui/sheet';
import { MOBILE_DRAWER_WIDTH } from '@/shared/ui/sidebar-context';
import { SettingsNav } from '@/widgets/settings-nav/settings-nav';
import type { SettingsSearchMatch } from '@/widgets/settings-nav/settings-search-engine';
import { SettingsNavSearch } from './settings-search';

export function SettingsNavDrawer({
  orgId,
  active,
  open,
  query,
  matches,
  onQueryChange,
  onOpenChange,
  onSelect,
}: {
  orgId: string;
  active: string;
  open: boolean;
  query: string;
  matches: Record<string, SettingsSearchMatch>;
  onQueryChange: (query: string) => void;
  onOpenChange: (open: boolean) => void;
  onSelect: (id: string) => void;
}) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="left"
        showCloseButton={false}
        className="gap-0 bg-sidebar p-0"
        style={{ width: MOBILE_DRAWER_WIDTH, maxWidth: '85vw' }}
        data-testid="settings-nav-drawer"
      >
        <div className="flex h-12 shrink-0 items-center gap-1 border-b px-2">
          <Link
            to={studioPath.desk(orgId)}
            onClick={() => onOpenChange(false)}
            className="flex h-7 min-w-0 flex-1 items-center gap-2 rounded-md px-2.5 text-muted-foreground text-sm transition-colors hover:bg-sidebar-accent/70 hover:text-sidebar-foreground"
          >
            <ArrowLeftIcon className="size-3.5 shrink-0" />
            Back to desk
          </Link>
          <Button
            variant="ghost"
            size="icon-sm"
            title="Close settings navigation"
            aria-label="Close settings navigation"
            onClick={() => onOpenChange(false)}
          >
            <XIcon />
          </Button>
        </div>
        <SettingsNavSearch value={query} onValueChange={onQueryChange} />
        <div className="min-h-0 flex-1 overflow-hidden">
          <SettingsNav
            groups={WINDOW_SETTINGS_GROUPS}
            active={active}
            query={query}
            matches={matches}
            vertical
            scrollActiveIntoView={open}
            testIdPrefix="settings-nav-mobile"
            onSelect={(next) => {
              onOpenChange(false);
              onSelect(next);
            }}
          />
        </div>
      </SheetContent>
    </Sheet>
  );
}
