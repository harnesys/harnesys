import type { AddonGrantEntry, OrgAddonDetail } from '@harnesys/contracts';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  EllipsisIcon,
  PackageOpenIcon,
  RefreshCwIcon,
  ShieldCheckIcon,
  Trash2Icon,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  addonPackagesQuery,
  pruneAddonPackages,
  rescanAddonPackages,
} from '@/shared/api/addon-packages';
import {
  disableOrgAddon,
  enableOrgAddon,
  getOrgAddon,
  orgAddonsQuery,
  watchAddonEvents,
} from '@/shared/api/addons';
import { studioPath } from '@/shared/config/routes';
import { dialog } from '@/shared/services/overlay';
import { Button } from '@/shared/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/shared/ui/dropdown-menu';
import { EntityAddCard, EntityCardGrid } from '@/shared/ui/entity-card';
import { RowListSkeleton, SettingsEmpty, SettingsErrorBanner } from '@/shared/ui/settings-kit';
import {
  SettingsFilterCount,
  SettingsPageHead,
  SettingsSearch,
  SettingsToolbar,
} from '@/shared/ui/settings-page';
import { Tabs, TabsList, TabsTrigger } from '@/shared/ui/tabs';
import { toast } from '@/shared/ui/toast';
import { AddonTile } from './addon-tile';
import { ConsentDialog } from './consent-dialog';
import { HostPolicyDialog } from './host-policy-dialog';
import { InstallAddonDialog } from './install-addon-dialog';
import type { AddonCardModel } from './lib/addon-cards';
import { buildCards } from './lib/addon-cards';

type AddonTab = 'installed' | 'marketplace';

interface AddonEmptyState {
  testId: string;
  title: string;
  description: string;
}

const MARKETPLACE_EMPTY: AddonEmptyState = {
  testId: 'manage-addons-marketplace-empty',
  title: 'No add-ons found',
  description:
    'Add-ons from the host directory appear here automatically. Use Reload after adding packages manually, or install one from a host folder or uploaded .zip.',
};

export function ManageAddonsPane({ orgId }: { orgId: string }) {
  const queryClient = useQueryClient();
  const list = useQuery(orgAddonsQuery(orgId));
  const packages = useQuery(addonPackagesQuery());
  const [consent, setConsent] = useState<OrgAddonDetail | null>(null);
  const [policyOpen, setPolicyOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [tab, setTab] = useState<AddonTab>('installed');

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ['addons', orgId] });
    void queryClient.invalidateQueries({ queryKey: ['addon-packages'] });
  };

  useEffect(() => {
    const unsubscribe = watchAddonEvents(orgId, {
      onEvent: () => {
        void queryClient.invalidateQueries({ queryKey: ['addons', orgId] });
      },
    });
    return unsubscribe;
  }, [queryClient, orgId]);

  const startEnable = async (addonId: string) => {
    setPending(true);
    setError(null);
    try {
      const detail = await getOrgAddon(orgId, addonId);
      setConsent(detail);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setPending(false);
    }
  };

  const confirmEnable = async (grants: AddonGrantEntry[]) => {
    if (!consent) {
      return;
    }
    setPending(true);
    setError(null);
    try {
      await enableOrgAddon(orgId, consent.addonId, { grants });
      setConsent(null);
      await invalidate();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setPending(false);
    }
  };

  const disable = async (addonId: string) => {
    setPending(true);
    setError(null);
    try {
      await disableOrgAddon(orgId, addonId);
      await invalidate();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setPending(false);
    }
  };

  const reload = async () => {
    setPending(true);
    setError(null);
    try {
      const result = await rescanAddonPackages();
      toast.add({
        type: result.added.length > 0 ? 'success' : 'info',
        title:
          result.added.length > 0
            ? `Registered ${result.added.length} new package version(s)`
            : 'Add-on directories scanned, nothing new found',
      });
      await invalidate();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setPending(false);
    }
  };

  const prune = async () => {
    setPending(true);
    setError(null);
    try {
      await pruneAddonPackages();
      toast.add({ type: 'success', title: 'Pruned unused package versions' });
      await invalidate();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setPending(false);
    }
  };

  const openInstallDialog = () => {
    void dialog
      .open<boolean, { source?: string }>(InstallAddonDialog, {
        title: 'Install package',
        description:
          'Scan a package directory or repository, review its permissions, then install it on this host.',
        className: 'sm:max-w-lg',
        testId: 'install-addon-dialog',
      })
      .then((installed) => {
        if (installed) {
          void invalidate();
        }
      });
  };

  const cards = buildCards(packages.data?.items ?? [], list.data?.items ?? []);
  const isPending = list.isPending || packages.isPending;
  const query = q.trim().toLowerCase();
  const matches = (card: AddonCardModel) =>
    query === '' ||
    card.title.toLowerCase().includes(query) ||
    card.description.toLowerCase().includes(query) ||
    card.id.toLowerCase().includes(query);
  const visibleCards = query === '' ? cards : cards.filter(matches);
  const installedCards = visibleCards.filter((card) => card.org?.enabled === true);
  const marketplaceCards = visibleCards.filter((card) => card.org?.enabled !== true);

  const renderTile = (card: AddonCardModel) => (
    <AddonTile
      key={card.id}
      card={card}
      pending={pending}
      path={studioPath.addon(orgId, card.id)}
      onEnable={() => void startEnable(card.id)}
      onDisable={() => void disable(card.id)}
    />
  );

  const renderGrid = (items: AddonCardModel[], addPlaceholder = false) => (
    <div data-testid="manage-addons-list">
      <EntityCardGrid className="lg:grid-cols-3">
        {items.map(renderTile)}
        {addPlaceholder ? (
          <EntityAddCard
            title="Add add-on"
            description="Browse the marketplace"
            onClick={() => setTab('marketplace')}
            testId="addon-add"
          />
        ) : null}
      </EntityCardGrid>
    </div>
  );

  const renderInstalled = () => {
    if (isPending) {
      return <RowListSkeleton rows={3} testId="manage-addons-skeleton" />;
    }
    if (installedCards.length === 0 && query !== '') {
      return (
        <SettingsEmpty
          title="No matches"
          description="Nothing matches this search."
          testId="manage-addons-installed-empty"
        />
      );
    }
    return renderGrid(installedCards, true);
  };

  const renderMarketplace = () => {
    if (isPending) {
      return <RowListSkeleton rows={3} testId="manage-addons-skeleton" />;
    }
    if (marketplaceCards.length > 0) {
      return renderGrid(marketplaceCards);
    }
    const searching = query !== '';
    return (
      <SettingsEmpty
        title={searching ? 'No matches' : MARKETPLACE_EMPTY.title}
        description={searching ? 'Nothing matches this search.' : MARKETPLACE_EMPTY.description}
        testId={MARKETPLACE_EMPTY.testId}
      />
    );
  };

  return (
    <div className="flex w-full flex-col gap-6" data-testid="manage-addons-pane">
      <SettingsPageHead
        title="Add-ons"
        count={isPending ? undefined : installedCards.length}
        description="Packages that extend this organization with capabilities, apps, and automations. Enable one to review and grant the rights it requests."
        actions={
          <>
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <Button variant="outline" size="icon" aria-label="More actions">
                    <EllipsisIcon />
                  </Button>
                }
              />
              <DropdownMenuContent align="end">
                <DropdownMenuItem
                  disabled={pending}
                  onClick={() => void reload()}
                  data-testid="addon-reload"
                >
                  <RefreshCwIcon />
                  Reload packages
                </DropdownMenuItem>
                <DropdownMenuItem
                  disabled={pending}
                  onClick={() => void prune()}
                  data-testid="addon-prune"
                >
                  <Trash2Icon />
                  Prune unused
                </DropdownMenuItem>
                <DropdownMenuItem
                  onClick={() => setPolicyOpen(true)}
                  data-testid="addon-source-policy"
                >
                  <ShieldCheckIcon />
                  Source policy
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <Button onClick={openInstallDialog} data-testid="addon-install">
              <PackageOpenIcon />
              Install package
            </Button>
          </>
        }
      />
      {error ? <SettingsErrorBanner message={error} testId="manage-addons-error" /> : null}
      <SettingsToolbar>
        <SettingsSearch
          value={q}
          onValueChange={setQ}
          placeholder="Search add-ons"
          ariaLabel="Search add-ons"
          className="sm:w-72"
        />
        <Tabs
          className="ml-auto"
          value={tab}
          onValueChange={(next) => {
            if (next === 'installed' || next === 'marketplace') {
              setTab(next);
            }
          }}
        >
          <TabsList aria-label="Filter add-ons">
            <TabsTrigger value="installed">
              Installed
              <SettingsFilterCount value={installedCards.length} />
            </TabsTrigger>
            <TabsTrigger value="marketplace">
              Marketplace
              <SettingsFilterCount value={marketplaceCards.length} />
            </TabsTrigger>
          </TabsList>
        </Tabs>
      </SettingsToolbar>
      {tab === 'installed' ? (
        <div data-testid="manage-addons-installed">{renderInstalled()}</div>
      ) : (
        <div data-testid="manage-addons-marketplace">{renderMarketplace()}</div>
      )}
      <ConsentDialog
        key={consent ? `${consent.addonId}:${consent.version}` : 'consent-none'}
        open={consent !== null}
        onOpenChange={(open) => {
          if (!open) {
            setConsent(null);
          }
        }}
        title={consent ? `Enable ${consent.title}` : ''}
        description="Review the rights the add-on requests. Required rights cannot be declined."
        permissions={consent?.permissions.declared ?? []}
        pending={pending}
        confirmLabel="Enable"
        onConfirm={(grants) => void confirmEnable(grants)}
      />
      {policyOpen ? <HostPolicyDialog onResolve={() => setPolicyOpen(false)} /> : null}
    </div>
  );
}
