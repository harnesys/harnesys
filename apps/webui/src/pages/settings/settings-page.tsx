import { useQuery } from '@tanstack/react-query';
import { MenuIcon } from 'lucide-react';
import { Suspense, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { orgAddonDetailQuery } from '@/shared/api/addons';
import { catalogQuery } from '@/shared/api/apps';
import { parseWindowSettingsCategory, studioPath } from '@/shared/config/routes';
import { findSettingsGroupLabel, findSettingsItem } from '@/shared/config/settings-nav';
import { useDesktopTitlebarMode } from '@/shared/lib/use-desktop-titlebar';
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from '@/shared/ui/breadcrumb';
import { Button } from '@/shared/ui/button';
import { SurfaceErrorBoundary } from '@/shared/ui/error-boundary';
import { Spinner } from '@/shared/ui/spinner';
import { useSettingsSearchMatches } from '@/widgets/settings-nav/settings-search-engine';
import { SettingsNavDrawer } from './ui/settings-nav-drawer';
import { SettingsNavSidebar } from './ui/settings-nav-sidebar';
import { SettingsPane } from './ui/settings-pane';
import { useSettingsPageTextIndex, useSettingsTextHighlight } from './ui/settings-search';

export function SettingsPage() {
  const { orgId, category, providerId, addonId } = useParams();
  const navigate = useNavigate();
  const active = parseWindowSettingsCategory(detailCategory(providerId, addonId, category));
  const detailId = providerId ?? addonId;
  const meta = findSettingsItem(active);
  const groupLabel = findSettingsGroupLabel(active);
  const [navOpen, setNavOpen] = useState(false);
  const [query, setQuery] = useState('');
  const mainRef = useRef<HTMLElement>(null);
  useDesktopTitlebarMode('integrated');
  const searchMatches = useSettingsSearchMatches(orgId ?? '', query);
  useSettingsTextHighlight(mainRef, query);
  useSettingsPageTextIndex(orgId ?? '', active, mainRef);

  if (!orgId) {
    return null;
  }

  return (
    <div
      className="flex h-svh min-h-0 w-full flex-col bg-background md:flex-row"
      data-testid="settings-page"
    >
      <SettingsNavSidebar
        orgId={orgId}
        active={active}
        query={query}
        matches={searchMatches}
        onQueryChange={setQuery}
        onSelect={(next) => {
          void navigate(studioPath.settings(orgId, parseWindowSettingsCategory(next)));
        }}
      />
      <SettingsNavDrawer
        orgId={orgId}
        active={active}
        open={navOpen}
        query={query}
        matches={searchMatches}
        onQueryChange={setQuery}
        onOpenChange={setNavOpen}
        onSelect={(next) => {
          void navigate(studioPath.settings(orgId, parseWindowSettingsCategory(next)));
        }}
      />
      <main ref={mainRef} className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
        <header
          className="settings-main-header flex h-12 shrink-0 items-center gap-2 border-b px-3 md:px-8"
          data-window-drag-region=""
        >
          <Button
            variant="ghost"
            size="icon-sm"
            className="-ml-1 shrink-0 md:hidden"
            title="Settings navigation"
            aria-label="Open settings navigation"
            data-testid="settings-nav-open"
            onClick={() => setNavOpen(true)}
          >
            <MenuIcon />
          </Button>
          <Breadcrumb className="min-w-0 flex-1">
            <BreadcrumbList className="gap-2 text-xs">
              {groupLabel ? (
                <>
                  <BreadcrumbItem>{groupLabel}</BreadcrumbItem>
                  <BreadcrumbSeparator />
                </>
              ) : null}
              {detailId ? (
                <>
                  <BreadcrumbItem>
                    <BreadcrumbLink render={<Link to={studioPath.settings(orgId, active)} />}>
                      {meta?.label ?? active}
                    </BreadcrumbLink>
                  </BreadcrumbItem>
                  <BreadcrumbSeparator />
                  <BreadcrumbItem>
                    <BreadcrumbPage className="font-medium">
                      {providerId ? (
                        <ProviderCrumb orgId={orgId} providerId={providerId} />
                      ) : (
                        <AddonCrumb orgId={orgId} addonId={addonId ?? ''} />
                      )}
                    </BreadcrumbPage>
                  </BreadcrumbItem>
                </>
              ) : (
                <BreadcrumbItem>
                  <BreadcrumbPage className="font-medium">{meta?.label ?? active}</BreadcrumbPage>
                </BreadcrumbItem>
              )}
            </BreadcrumbList>
          </Breadcrumb>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto">
          <div
            className="mx-auto flex min-h-full w-full max-w-6xl flex-col gap-8 px-4 py-6 md:px-6 md:py-8"
            data-testid={`settings-pane-${active}`}
          >
            <SurfaceErrorBoundary
              surface="Settings"
              resetKey={`${orgId}:${active}:${providerId ?? ''}:${addonId ?? ''}`}
              onBackToDesk={() => {
                void navigate(studioPath.desk(orgId));
              }}
              testId="settings-error-boundary"
            >
              <Suspense fallback={<Spinner className="mx-auto my-12 size-5" />}>
                <SettingsPane
                  category={active}
                  orgId={orgId}
                  providerId={providerId}
                  addonId={addonId}
                />
              </Suspense>
            </SurfaceErrorBoundary>
          </div>
        </div>
      </main>
    </div>
  );
}

function detailCategory(
  providerId: string | undefined,
  addonId: string | undefined,
  category: string | undefined,
): string | undefined {
  if (providerId) {
    return 'apps';
  }
  if (addonId) {
    return 'addons';
  }
  return category;
}

function ProviderCrumb({ orgId, providerId }: { orgId: string; providerId: string }) {
  const catalog = useQuery(catalogQuery(orgId));
  return <>{catalog.data?.providers.find((item) => item.id === providerId)?.label ?? providerId}</>;
}

function AddonCrumb({ orgId, addonId }: { orgId: string; addonId: string }) {
  const detail = useQuery(orgAddonDetailQuery(orgId, addonId));
  return <>{detail.data?.title ?? addonId}</>;
}
