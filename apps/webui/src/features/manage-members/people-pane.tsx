import { useQuery, useQueryClient } from '@tanstack/react-query';
import { PlusIcon } from 'lucide-react';
import { openMarketplace } from '@/features/preset-marketplace';
import { orgActorsQuery } from '@/shared/api';
import { memberInvitesQueryKey, membersQuery } from '@/shared/api/members';
import { useCurrentUserQuery } from '@/shared/api/sessions';
import { Button } from '@/shared/ui/button';
import { SettingsPageHead } from '@/shared/ui/settings-page';
import { openInviteMemberDialog } from './invite-member-dialog';
import { directoryActors } from './model/people-filters';
import { MemberInvitesContainer } from './ui/member-invites-container';
import { PeopleDirectory } from './ui/people-directory';

function queryErrorText(isError: boolean, error: unknown, fallback: string): string | null {
  if (!isError) {
    return null;
  }
  return error instanceof Error ? error.message : fallback;
}

export function OrgPeoplePane({ orgId }: { orgId: string }) {
  const queryClient = useQueryClient();
  const me = useCurrentUserQuery({ orgId });
  const actorsQuery = useQuery(orgActorsQuery(orgId));
  const membersResult = useQuery({
    ...membersQuery(orgId),
    enabled: me.data?.capabilities.includes('member.read') ?? false,
  });
  const canInvite = me.data?.capabilities.includes('member.invite') ?? false;
  const canManage = me.data?.capabilities.includes('member.manage') ?? false;
  const canManageAgents = me.data?.capabilities.includes('agent.manage') ?? false;
  const canReadAccess = me.data?.capabilities.includes('member.read') ?? false;
  const actors = actorsQuery.data?.items ?? [];
  const members = membersResult.data ?? [];
  const directoryError = queryErrorText(
    actorsQuery.isError,
    actorsQuery.error,
    'Could not load the actor directory',
  );
  const accessError = queryErrorText(
    membersResult.isError,
    membersResult.error,
    'Could not load membership access',
  );
  const onInvite = () => {
    void openInviteMemberDialog(orgId).then(() => {
      void queryClient.invalidateQueries({ queryKey: memberInvitesQueryKey(orgId) });
      void queryClient.invalidateQueries({ queryKey: membersQuery(orgId).queryKey });
    });
  };
  return (
    <div className="flex w-full flex-col gap-6" data-testid="people-pane">
      <SettingsPageHead
        title="Members"
        count={actorsQuery.isSuccess ? directoryActors(actors, 'all').length : undefined}
        description="People and agents share one directory. Units, roles, and ownership follow the organization structure, so there is no second access list to reconcile."
        actions={
          canManageAgents || canInvite ? (
            <>
              {canManageAgents ? (
                <Button
                  type="button"
                  variant="outline"
                  data-testid="people-create-agent"
                  onClick={() => {
                    void openMarketplace({
                      kind: 'agent',
                      onCreated: () => {
                        void actorsQuery.refetch();
                      },
                    });
                  }}
                >
                  <PlusIcon />
                  New agent
                </Button>
              ) : null}
              {canInvite ? (
                <Button type="button" data-testid="people-invite" onClick={onInvite}>
                  <PlusIcon />
                  Invite member
                </Button>
              ) : null}
            </>
          ) : undefined
        }
      />
      <PeopleDirectory
        orgId={orgId}
        actors={actors}
        members={members}
        membersLoading={canReadAccess && membersResult.isPending}
        accessReadable={canReadAccess}
        accessError={accessError}
        currentUserId={me.data?.userId}
        canManage={canManage}
        canManageAgents={canManageAgents}
        loading={actorsQuery.isPending}
        error={directoryError}
        onRetry={() => void actorsQuery.refetch()}
      />
      {canInvite ? (
        <MemberInvitesContainer
          orgId={orgId}
          memberNames={
            new Map(members.map((member) => [member.userId, member.name.trim() || member.login]))
          }
        />
      ) : null}
    </div>
  );
}
