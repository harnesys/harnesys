import { useQuery, useQueryClient } from '@tanstack/react-query';
import { PlusIcon } from 'lucide-react';
import { useState } from 'react';
import { orgActorsQuery } from '@/shared/api';
import { memberInvitesQueryKey } from '@/shared/api/members';
import { currentUserQuery } from '@/shared/api/sessions';
import { Button } from '@/shared/ui/button';
import { RowHeader } from '@/shared/ui/capability-rows';
import { Tabs, TabsList, TabsTrigger } from '@/shared/ui/tabs';
import { openInviteMemberDialog } from './invite-member-dialog';
import { MembersAccess } from './ui/members-access';
import { PeopleDirectory } from './ui/people-directory';

type PeopleTab = 'directory' | 'access';

function queryErrorText(isError: boolean, error: unknown, fallback: string): string | null {
  if (!isError) {
    return null;
  }
  return error instanceof Error ? error.message : fallback;
}

export function OrgPeoplePane({ orgId }: { orgId: string }) {
  const queryClient = useQueryClient();
  const me = useQuery(currentUserQuery());
  const actorsQuery = useQuery(orgActorsQuery(orgId));
  const [tab, setTab] = useState<PeopleTab>('directory');
  const canInvite = me.data?.capabilities.includes('member.invite') ?? false;
  const canManage = me.data?.capabilities.includes('member.manage') ?? false;
  const actors = actorsQuery.data?.items ?? [];
  const directoryError = queryErrorText(
    actorsQuery.isError,
    actorsQuery.error,
    'Could not load the actor directory',
  );
  const onInvite = () => {
    void openInviteMemberDialog(orgId).then(() => {
      void queryClient.invalidateQueries({ queryKey: memberInvitesQueryKey(orgId) });
    });
  };
  return (
    <div className="flex w-full flex-col gap-4" data-testid="people-pane">
      <RowHeader
        label="People"
        count={actorsQuery.data ? actors.length : undefined}
        description="People and agents share one directory. Units, roles and ownership come from the organization structure."
      >
        {canInvite ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            data-testid="people-invite"
            onClick={onInvite}
          >
            <PlusIcon />
            Invite member
          </Button>
        ) : null}
      </RowHeader>
      <Tabs
        value={tab}
        onValueChange={(next) => setTab(next === 'access' ? 'access' : 'directory')}
      >
        <TabsList>
          <TabsTrigger value="directory" data-testid="people-tab-directory">
            Directory
          </TabsTrigger>
          <TabsTrigger value="access" data-testid="people-tab-access">
            Membership access
          </TabsTrigger>
        </TabsList>
      </Tabs>
      {tab === 'directory' ? (
        <PeopleDirectory
          orgId={orgId}
          actors={actors}
          loading={actorsQuery.isPending}
          error={directoryError}
          onRetry={() => void actorsQuery.refetch()}
        />
      ) : (
        <MembersAccess
          orgId={orgId}
          canManage={canManage}
          canInvite={canInvite}
          onInvite={onInvite}
        />
      )}
    </div>
  );
}
