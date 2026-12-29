import type { ActorPublic } from '@harnesys/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { type ReactNode, useState } from 'react';
import { ActorCardSheet } from '@/entities/actor';
import { useMessageActor } from '@/features/message-actor';
import { myActorQuery, orgActorsQueryKey } from '@/shared/api';
import { orgScopedAgentsQueryKey } from '@/shared/api/agents';
import {
  type MemberCapability,
  type MemberView,
  membersQueryKey,
  updateMember,
} from '@/shared/api/members';
import { currentUserQueryRootKey } from '@/shared/api/sessions';
import { Button } from '@/shared/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/shared/ui/select';
import { RowListSkeleton, SettingsEmpty, SettingsErrorBanner } from '@/shared/ui/settings-kit';
import { SettingsFilterCount, SettingsSearch, SettingsToolbar } from '@/shared/ui/settings-page';
import { Tabs, TabsList, TabsTrigger } from '@/shared/ui/tabs';
import { toast } from '@/shared/ui/toast';
import { useNow } from '@/widgets/chat-transcript/model/use-now';
import { openAgentSettings } from '../model/agent-settings';
import {
  ALL_OWNERS,
  ALL_UNITS,
  directoryActors,
  filterPeople,
  INITIAL_PEOPLE_FILTERS,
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
import { openRemoveAgentDialog, removableAgent } from '../remove-agent-impact-dialog';
import { openRemoveMemberDialog } from '../remove-member-impact-dialog';
import { openResetMemberPasswordDialog } from '../reset-member-password-dialog';
import { AgentManagementActions } from './agent-management-actions';
import { MemberAccessSheet } from './member-access-sheet';
import { MemberManagementActions, MemberManagementSection } from './member-management-section';
import { PeopleTableHead, PersonRow } from './people-row';
import { PeopleTableFooter } from './people-table-footer';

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

export function PeopleDirectory({
  orgId,
  actors,
  members,
  membersLoading,
  accessReadable,
  accessError,
  currentUserId,
  canManage,
  canManageAgents,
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
  canManageAgents: boolean;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
}) {
  const queryClient = useQueryClient();
  const me = useQuery(myActorQuery(orgId));
  const messageActor = useMessageActor();
  const now = useNow(30_000);
  const [filters, setFilters] = useState<PeopleFilters>(INITIAL_PEOPLE_FILTERS);
  const [openActorId, setOpenActorId] = useState<string | null>(null);
  const [accessMember, setAccessMember] = useState<MemberView | null>(null);
  const visible = filterPeople(actors, filters, me.data?.id ?? null);
  const scoped = directoryActors(actors, filters.status);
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
    all: scoped.length,
    user: scoped.filter((actor) => actor.kind === 'user').length,
    agent: scoped.filter((actor) => actor.kind === 'agent').length,
  };

  const invalidate = async () => {
    await queryClient.invalidateQueries({ queryKey: membersQueryKey(orgId) });
    await queryClient.invalidateQueries({ queryKey: currentUserQueryRootKey() });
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
    setOpenActorId(null);
    void openRemoveMemberDialog(orgId, {
      userId: member.userId,
      name: member.name,
      login: member.login,
      isSelf: member.userId === currentUserId,
    }).then(async (removed) => {
      if (!removed) {
        return;
      }
      if (accessMember?.userId === member.userId) {
        setAccessMember(null);
      }
      await invalidate();
      toast.add({ title: 'Member removed', description: member.login });
    });
  };
  const openAccess = (member: MemberView) => {
    setOpenActorId(null);
    setAccessMember(member);
  };
  const onRemoveAgent = (actor: ActorPublic) => {
    setOpenActorId(null);
    void openRemoveAgentDialog(orgId, actor).then(async (removed) => {
      if (!removed) {
        return;
      }
      await queryClient.invalidateQueries({ queryKey: orgActorsQueryKey(orgId) });
      await queryClient.invalidateQueries({ queryKey: orgScopedAgentsQueryKey });
      toast.add({ title: 'Agent removed', description: actor.displayName });
    });
  };

  let sheetFooter: ReactNode = null;
  if (openActorMember && canManage) {
    sheetFooter = (
      <MemberManagementActions
        member={openActorMember}
        canManage={canManage}
        onManageAccess={() => openAccess(openActorMember)}
        onResetPassword={() => onResetPassword(openActorMember)}
        onRemove={() => onRemove(openActorMember)}
      />
    );
  } else if (openActor && removableAgent(openActor, canManageAgents)) {
    sheetFooter = (
      <AgentManagementActions actor={openActor} onRemove={() => onRemoveAgent(openActor)} />
    );
  }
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
              onClick={() => setFilters(INITIAL_PEOPLE_FILTERS)}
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
            <table className="w-full min-w-[48rem] text-sm">
              <PeopleTableHead />
              <tbody>
                {visible.map((actor) => {
                  const member = memberForActor(actor);
                  return (
                    <PersonRow
                      key={actor.id}
                      orgId={orgId}
                      actor={actor}
                      member={member}
                      accessReadable={accessReadable}
                      currentUserId={currentUserId ?? null}
                      canManage={canManage && !membersLoading}
                      canConfigureAgent={canManageAgents}
                      now={now}
                      onOpen={() => setOpenActorId(actor.id)}
                      onConfigureAgent={() => {
                        void openAgentSettings(orgId, actor, queryClient);
                      }}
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
          <PeopleTableFooter
            visible={visible}
            total={scoped.length}
            hiddenDeparted={filters.status === 'all' ? actors.length - scoped.length : 0}
          />
        </div>
      ) : null}

      <ActorCardSheet
        orgId={orgId}
        actor={openActor}
        actors={actors}
        open={openActor !== null}
        onClose={() => setOpenActorId(null)}
        onMessage={messageActor}
        extra={openActorMember ? <MemberManagementSection member={openActorMember} /> : null}
        footer={sheetFooter}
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
