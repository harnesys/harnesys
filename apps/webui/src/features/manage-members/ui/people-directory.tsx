import type { ActorPublic } from '@harnesys/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { ActorCardSheet } from '@/entities/actor';
import { useMessageActor } from '@/features/message-actor';
import { myActorQuery } from '@/shared/api';
import {
  type MemberCapability,
  type MemberView,
  membersQueryKey,
  removeMember,
  updateMember,
} from '@/shared/api/members';
import { currentUserQueryKey } from '@/shared/api/sessions';
import { alert } from '@/shared/services/overlay';
import { Button } from '@/shared/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/shared/ui/select';
import { RowListSkeleton, SettingsEmpty, SettingsErrorBanner } from '@/shared/ui/settings-kit';
import { SettingsFilterCount, SettingsSearch, SettingsToolbar } from '@/shared/ui/settings-page';
import { StatusDot } from '@/shared/ui/status-dot';
import { Tabs, TabsList, TabsTrigger } from '@/shared/ui/tabs';
import { toast } from '@/shared/ui/toast';
import {
  ALL_OWNERS,
  ALL_UNITS,
  filterPeople,
  MY_AGENTS,
  NO_OWNER,
  NO_UNIT,
  ownerFilterValue,
  type PeopleFilters,
  type PeopleKindFilter,
  type PeopleStatusFilter,
  peopleOwnerOptions,
  peopleUnitOptions,
  unitFilterValue,
} from '../model/people-filters';
import { openResetMemberPasswordDialog } from '../reset-member-password-dialog';
import { MemberAccessSheet } from './member-access-sheet';
import { MemberManagementActions, MemberManagementSection } from './member-management-section';
import { PeopleTableHead, PersonRow } from './people-row';

const KIND_FILTERS: readonly { value: PeopleKindFilter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'user', label: 'People' },
  { value: 'agent', label: 'Agents' },
];

const STATUS_FILTERS: readonly { value: PeopleStatusFilter; label: string }[] = [
  { value: 'all', label: 'Any status' },
  { value: 'active', label: 'Active' },
  { value: 'inactive', label: 'Inactive' },
  { value: 'departed', label: 'Departed' },
];

const initialFilters: PeopleFilters = {
  kind: 'all',
  unit: ALL_UNITS,
  status: 'all',
  owner: ALL_OWNERS,
  query: '',
};

export function PeopleDirectory({
  orgId,
  actors,
  members,
  membersLoading,
  accessReadable,
  accessError,
  currentUserId,
  canManage,
  loading,
  error,
  onRetry,
}: {
  orgId: string;
  actors: readonly ActorPublic[];
  members: readonly MemberView[];
  membersLoading: boolean;
  accessReadable: boolean;
  accessError: string | null;
  currentUserId: string | undefined;
  canManage: boolean;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
}) {
  const queryClient = useQueryClient();
  const me = useQuery(myActorQuery(orgId));
  const messageActor = useMessageActor();
  const [filters, setFilters] = useState<PeopleFilters>(initialFilters);
  const [openActorId, setOpenActorId] = useState<string | null>(null);
  const [accessMember, setAccessMember] = useState<MemberView | null>(null);
  const visible = filterPeople(actors, filters, me.data?.id ?? null);
  const openActor = actors.find((actor) => actor.id === openActorId) ?? null;
  const memberByLogin = new Map(members.map((member) => [member.login.toLowerCase(), member]));
  const memberByName = new Map<string, MemberView | null>();
  for (const member of members) {
    const name = member.name.trim().toLowerCase();
    memberByName.set(name, memberByName.has(name) ? null : member);
  }
  const memberForActor = (actor: ActorPublic | null): MemberView | null => {
    if (actor?.kind !== 'user') {
      return null;
    }
    const byHandle = actor.handle ? (memberByLogin.get(actor.handle.toLowerCase()) ?? null) : null;
    if (byHandle) {
      return byHandle;
    }
    return memberByName.get(actor.displayName.trim().toLowerCase()) ?? null;
  };
  const openActorMember = memberForActor(openActor);
  const unitOptions = peopleUnitOptions(actors);
  const ownerOptions = peopleOwnerOptions(actors);
  const kindCounts = {
    all: actors.length,
    user: actors.filter((actor) => actor.kind === 'user').length,
    agent: actors.filter((actor) => actor.kind === 'agent').length,
  };

  const invalidate = async () => {
    await queryClient.invalidateQueries({ queryKey: membersQueryKey(orgId) });
    await queryClient.invalidateQueries({ queryKey: currentUserQueryKey() });
  };
  const update = useMutation({
    mutationFn: (input: { member: MemberView; capabilities: MemberCapability[] }) =>
      updateMember(orgId, input.member.userId, input.capabilities),
    onSuccess: async (_result, input) => {
      setAccessMember(null);
      await invalidate();
      toast.add({ title: 'Access updated', description: input.member.login });
    },
    onError: (err: Error) => {
      toast.add({ title: 'Access update failed', description: err.message });
    },
  });
  const remove = useMutation({
    mutationFn: (member: MemberView) => removeMember(orgId, member.userId),
    onSuccess: async (_result, member) => {
      if (accessMember?.userId === member.userId) {
        setAccessMember(null);
      }
      if (openActorMember?.userId === member.userId) {
        setOpenActorId(null);
      }
      await invalidate();
      toast.add({ title: 'Member removed', description: member.login });
    },
    onError: (err: Error) => {
      toast.add({ title: 'Removal failed', description: err.message });
    },
  });

  const onResetPassword = (member: MemberView) => {
    void openResetMemberPasswordDialog(orgId, {
      userId: member.userId,
      name: member.name,
      login: member.login,
    }).then((result) => {
      if (result) {
        toast.add({ title: 'Password reset', description: member.login });
      }
    });
  };
  const onRemove = (member: MemberView) => {
    void alert
      .confirm({
        title: `Remove ${member.name}?`,
        description:
          'They lose access to this organization and their sessions are revoked immediately. The account itself stays.',
        confirmText: 'Remove',
        variant: 'destructive',
      })
      .then((ok) => {
        if (ok) {
          remove.mutate(member);
        }
      });
  };
  const openAccess = (member: MemberView) => {
    setOpenActorId(null);
    setAccessMember(member);
  };
  const activeCount = visible.filter((actor) => actor.status === 'active').length;
  const departedCount = visible.filter((actor) => actor.status === 'departed').length;
  const inactiveCount = visible.length - activeCount - departedCount;

  return (
    <div className="flex flex-col gap-6" data-testid="people-directory">
      <SettingsToolbar>
        <SettingsSearch
          value={filters.query}
          onValueChange={(query) => setFilters((current) => ({ ...current, query }))}
          placeholder="Search name, handle, or unit"
          ariaLabel="Search members"
        />
        <Tabs
          value={filters.kind}
          onValueChange={(next) => {
            if (next === 'all' || next === 'user' || next === 'agent') {
              setFilters((current) => ({
                ...current,
                kind: next,
                owner: next === 'user' ? ALL_OWNERS : current.owner,
              }));
            }
          }}
        >
          <TabsList>
            {KIND_FILTERS.map((filter) => (
              <TabsTrigger key={filter.value} value={filter.value}>
                {filter.label}
                <SettingsFilterCount value={kindCounts[filter.value]} />
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
        <span className="ml-auto" />
        <Select
          value={filters.unit}
          items={{
            [ALL_UNITS]: 'Any unit',
            [NO_UNIT]: 'No unit',
            ...Object.fromEntries(unitOptions.map((unit) => [unitFilterValue(unit.id), unit.name])),
          }}
          onValueChange={(next) =>
            setFilters((current) => ({ ...current, unit: next ?? ALL_UNITS }))
          }
        >
          <SelectTrigger size="sm" className="w-36">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL_UNITS}>Any unit</SelectItem>
            <SelectItem value={NO_UNIT}>No unit</SelectItem>
            {unitOptions.map((unit) => (
              <SelectItem key={unit.id} value={unitFilterValue(unit.id)}>
                {unit.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select
          value={filters.status}
          items={Object.fromEntries(STATUS_FILTERS.map((item) => [item.value, item.label]))}
          onValueChange={(next) => {
            if (next === 'all' || next === 'active' || next === 'inactive' || next === 'departed') {
              setFilters((current) => ({ ...current, status: next }));
            }
          }}
        >
          <SelectTrigger size="sm" className="w-32">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {STATUS_FILTERS.map((item) => (
              <SelectItem key={item.value} value={item.value}>
                {item.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select
          value={filters.owner}
          items={{
            [ALL_OWNERS]: 'Any owner',
            ...(me.data ? { [MY_AGENTS]: 'My agents' } : {}),
            [NO_OWNER]: 'No owner',
            ...Object.fromEntries(
              ownerOptions.map((owner) => [ownerFilterValue(owner.id), owner.displayName]),
            ),
          }}
          onValueChange={(next) => {
            const owner = next ?? ALL_OWNERS;
            setFilters((current) => ({
              ...current,
              owner,
              kind: owner === ALL_OWNERS ? current.kind : 'agent',
            }));
          }}
        >
          <SelectTrigger size="sm" className="w-36">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL_OWNERS}>Any owner</SelectItem>
            {me.data ? <SelectItem value={MY_AGENTS}>My agents</SelectItem> : null}
            <SelectItem value={NO_OWNER}>No owner</SelectItem>
            {ownerOptions.map((owner) => (
              <SelectItem key={owner.id} value={ownerFilterValue(owner.id)}>
                {owner.displayName}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </SettingsToolbar>

      {loading ? <RowListSkeleton rows={4} testId="people-loading" /> : null}
      {error ? (
        <SettingsErrorBanner message={error} onRetry={onRetry} testId="people-error" />
      ) : null}
      {accessError ? (
        <SettingsErrorBanner message={accessError} testId="people-access-error" />
      ) : null}
      {!loading && !error && actors.length === 0 ? (
        <SettingsEmpty
          title="No members yet"
          description="People appear after they join; agents appear after they are created."
          testId="people-empty"
        />
      ) : null}
      {!loading && !error && actors.length > 0 && visible.length === 0 ? (
        <SettingsEmpty
          title="No matching members"
          description="Try a different name, unit, or kind."
          action={
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setFilters(initialFilters)}
            >
              Clear filters
            </Button>
          }
          testId="people-no-matches"
        />
      ) : null}
      {visible.length > 0 ? (
        <div className="overflow-hidden rounded-xl border bg-card" data-testid="people-table">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[42rem] text-sm">
              <PeopleTableHead />
              <tbody>
                {visible.map((actor) => {
                  const member = memberForActor(actor);
                  return (
                    <PersonRow
                      key={actor.id}
                      actor={actor}
                      member={member}
                      accessReadable={accessReadable}
                      currentUserId={currentUserId ?? null}
                      canManage={canManage && !membersLoading}
                      onOpen={() => setOpenActorId(actor.id)}
                      onManageAccess={() => {
                        if (member) {
                          openAccess(member);
                        }
                      }}
                      onResetPassword={() => {
                        if (member) {
                          onResetPassword(member);
                        }
                      }}
                      onRemove={() => {
                        if (member) {
                          onRemove(member);
                        }
                      }}
                    />
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="flex flex-wrap items-center gap-2 border-t px-3 py-2 text-muted-foreground text-xs">
            <span>
              Showing <span className="font-mono tabular-nums">{visible.length}</span> of{' '}
              <span className="font-mono tabular-nums">{actors.length}</span> members
            </span>
            <span className="flex items-center gap-3">
              <span className="flex items-center gap-1.5">
                <StatusDot tone="ok" />
                {activeCount} active
              </span>
              {inactiveCount > 0 ? (
                <span className="flex items-center gap-1.5">
                  <StatusDot tone="warn" />
                  {inactiveCount} inactive
                </span>
              ) : null}
              {departedCount > 0 ? (
                <span className="flex items-center gap-1.5">
                  <StatusDot tone="danger" />
                  {departedCount} departed
                </span>
              ) : null}
            </span>
          </div>
        </div>
      ) : null}

      <ActorCardSheet
        actor={openActor}
        actors={actors}
        open={openActor !== null}
        onClose={() => setOpenActorId(null)}
        onMessage={messageActor}
        extra={openActorMember ? <MemberManagementSection member={openActorMember} /> : null}
        footer={
          openActorMember && canManage ? (
            <MemberManagementActions
              member={openActorMember}
              canManage={canManage}
              onManageAccess={() => openAccess(openActorMember)}
              onResetPassword={() => onResetPassword(openActorMember)}
              onRemove={() => onRemove(openActorMember)}
            />
          ) : null
        }
      />
      <MemberAccessSheet
        open={accessMember !== null}
        member={accessMember}
        busy={update.isPending}
        onClose={() => setAccessMember(null)}
        onSave={(capabilities) => {
          if (accessMember) {
            update.mutate({ member: accessMember, capabilities });
          }
        }}
      />
    </div>
  );
}
