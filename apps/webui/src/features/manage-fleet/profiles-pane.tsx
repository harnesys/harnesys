import { useQuery, useQueryClient } from '@tanstack/react-query';
import { PlusIcon, ServerIcon } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import {
  createExecutionProfile,
  executionProfilesQuery,
  executionProfilesQueryKey,
  fleetNodesQuery,
} from '@/shared/api';
import { studioPath } from '@/shared/config/routes';
import { Button, buttonVariants } from '@/shared/ui/button';
import { EntityAddCard, EntityCardGrid } from '@/shared/ui/entity-card';
import { RowListSkeleton, SettingsEmpty, SettingsErrorBanner } from '@/shared/ui/settings-kit';
import {
  SettingsFilterCount,
  SettingsPageHead,
  SettingsSearch,
  SettingsToolbar,
} from '@/shared/ui/settings-page';
import { StatusDot } from '@/shared/ui/status-dot';
import { Tabs, TabsList, TabsTrigger } from '@/shared/ui/tabs';
import { DefaultHostSandboxSection } from './default-host-sandbox-section';
import { resolveHostStatus } from './fleet-host-status';
import { NewProfileSheet } from './new-profile-sheet';
import { ProfileCard } from './profile-card';
import { ProfileDetailSheet } from './profile-detail-sheet';

type ProfileFilter = 'all' | 'default' | 'custom';

export function ProfilesPane({ orgId }: { orgId: string }) {
  const queryClient = useQueryClient();
  const profilesQuery = useQuery(executionProfilesQuery(orgId));
  const nodesQuery = useQuery(fleetNodesQuery);
  const profiles = profilesQuery.data?.items ?? [];
  const nodes = nodesQuery.data ?? [];
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<ProfileFilter>('all');
  const [selectedProfileId, setSelectedProfileId] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [createError, setCreateError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const selectedProfile = selectedProfileId
    ? (profiles.find((profile) => profile.id === selectedProfileId) ?? null)
    : null;
  const onlineHosts = nodes.filter((node) => resolveHostStatus(node) === 'online').length;
  const defaultCount = profiles.filter((profile) => profile.isDefault).length;
  const customCount = profiles.length - defaultCount;
  const normalizedSearch = search.trim().toLowerCase();
  const visibleProfiles = profiles.filter((profile) => {
    if (filter === 'default' && !profile.isDefault) {
      return false;
    }
    if (filter === 'custom' && profile.isDefault) {
      return false;
    }
    return normalizedSearch.length === 0 || profile.name.toLowerCase().includes(normalizedSearch);
  });
  let queryError: string | null = null;
  if (profilesQuery.isError) {
    queryError =
      profilesQuery.error instanceof Error
        ? profilesQuery.error.message
        : 'Could not load execution profiles';
  }
  const loaded = !profilesQuery.isPending;
  const showEmpty = loaded && !profilesQuery.isError && profiles.length === 0;
  const showNoMatches =
    loaded && !profilesQuery.isError && profiles.length > 0 && visibleProfiles.length === 0;
  const showGrid = loaded && visibleProfiles.length > 0;

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: executionProfilesQueryKey(orgId) });
  };

  const openCreate = () => {
    setNewName('');
    setCreateError(null);
    setCreateOpen(true);
  };

  const onCreateOpenChange = (open: boolean) => {
    setCreateOpen(open);
    if (!open) {
      setNewName('');
      setCreateError(null);
    }
  };

  const onCreate = async () => {
    const name = newName.trim();
    if (!name || busy) {
      return;
    }
    setBusy(true);
    setCreateError(null);
    try {
      await createExecutionProfile(orgId, name);
      setNewName('');
      setCreateOpen(false);
      await refresh();
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex w-full flex-col gap-6" data-testid="profiles-pane">
      <SettingsPageHead
        title="Execution"
        count={profilesQuery.isSuccess ? profiles.length : undefined}
        description="A profile is a pool of hosts where agents may run. Every agent uses a profile; the default catches anything that has not been assigned one."
        actions={
          <>
            <Link to={studioPath.hosts(orgId)} className={buttonVariants({ variant: 'outline' })}>
              <ServerIcon />
              Manage hosts
            </Link>
            <Button type="button" onClick={openCreate}>
              <PlusIcon />
              New profile
            </Button>
          </>
        }
      />
      {queryError ? (
        <SettingsErrorBanner
          message={queryError}
          onRetry={() => void profilesQuery.refetch()}
          testId="fleet-profiles-load-error"
        />
      ) : null}

      <DefaultHostSandboxSection orgId={orgId} />

      <div className="flex flex-col gap-6" data-testid="fleet-profiles">
        {profiles.length > 0 ? (
          <SettingsToolbar>
            <SettingsSearch
              value={search}
              onValueChange={setSearch}
              placeholder="Search profiles"
              ariaLabel="Search execution profiles"
              testId="fleet-profiles-search"
            />

            <Tabs
              value={filter}
              onValueChange={(value) => {
                if (value === 'all' || value === 'default' || value === 'custom') {
                  setFilter(value);
                }
              }}
            >
              <TabsList>
                <TabsTrigger value="all">
                  All <SettingsFilterCount value={profiles.length} />
                </TabsTrigger>
                <TabsTrigger value="default">
                  Default <SettingsFilterCount value={defaultCount} />
                </TabsTrigger>
                <TabsTrigger value="custom">
                  Custom <SettingsFilterCount value={customCount} />
                </TabsTrigger>
              </TabsList>
            </Tabs>

            <span className="ml-auto flex items-center gap-1.5 text-muted-foreground text-xs tabular-nums">
              <StatusDot tone="ok" />
              {onlineHosts} online
              <StatusDot tone="off" className="ml-2" />
              {nodes.length - onlineHosts} offline
            </span>
          </SettingsToolbar>
        ) : null}

        {profilesQuery.isPending ? (
          <RowListSkeleton rows={2} testId="fleet-profiles-loading" />
        ) : null}

        {showEmpty ? (
          <SettingsEmpty
            title="No execution profiles yet"
            description="Create a profile, then assign hosts that can take work for it."
            action={
              <Button type="button" size="sm" onClick={openCreate}>
                <PlusIcon />
                New profile
              </Button>
            }
            testId="fleet-profiles-empty"
          />
        ) : null}

        {showNoMatches ? (
          <SettingsEmpty
            title="No profiles match"
            description="Try another name or switch the filter."
            action={
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setSearch('');
                  setFilter('all');
                }}
              >
                Clear filters
              </Button>
            }
            testId="fleet-profiles-no-match"
          />
        ) : null}

        {showGrid ? (
          <div data-testid="fleet-profiles-list">
            <EntityCardGrid className="lg:grid-cols-3">
              {visibleProfiles.map((profile) => (
                <ProfileCard
                  key={profile.id}
                  profile={profile}
                  nodes={nodes}
                  onOpen={() => setSelectedProfileId(profile.id)}
                />
              ))}
              <EntityAddCard
                title="New profile"
                description="Group hosts for a type of work"
                onClick={openCreate}
              />
            </EntityCardGrid>
          </div>
        ) : null}
      </div>

      <ProfileDetailSheet
        orgId={orgId}
        profile={selectedProfile}
        onClose={() => setSelectedProfileId(null)}
      />
      <NewProfileSheet
        open={createOpen}
        onOpenChange={onCreateOpenChange}
        name={newName}
        onNameChange={setNewName}
        busy={busy}
        error={createError}
        onCreate={() => void onCreate()}
      />
    </div>
  );
}
