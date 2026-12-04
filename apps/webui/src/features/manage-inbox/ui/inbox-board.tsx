import type { InboxItemKind, InboxStatus } from '@harnesys/contracts';
import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { useOrgId } from '@/shared/config/location';
import { Button } from '@/shared/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/shared/ui/tabs';
import { useInboxUnread, useMarkAllInboxRead } from '../model/use-inbox-items';
import { ApprovalsPanel } from './approvals-panel';
import { InboxList } from './inbox-list';

type InboxTab = 'all' | 'assignments' | 'mentions' | 'approvals' | 'escalations';

const TAB_KINDS: Record<Exclude<InboxTab, 'approvals'>, InboxItemKind | undefined> = {
  all: undefined,
  assignments: 'assignment',
  mentions: 'mention',
  escalations: 'escalation',
};

function parseInboxTab(value: string | null): InboxTab {
  if (
    value === 'assignments' ||
    value === 'mentions' ||
    value === 'approvals' ||
    value === 'escalations'
  ) {
    return value;
  }
  return 'all';
}

export function InboxBoard() {
  const orgId = useOrgId() ?? '';
  const [searchParams, setSearchParams] = useSearchParams();
  const tab = parseInboxTab(searchParams.get('tab'));
  const selectedApprovalId = searchParams.get('approval');
  const [status, setStatus] = useState<InboxStatus>('unread');
  const unread = useInboxUnread(orgId);
  const selectTab = (value: string) => {
    const nextTab = parseInboxTab(value);
    const next = new URLSearchParams(searchParams);
    next.set('tab', nextTab);
    if (nextTab !== 'approvals') {
      next.delete('approval');
    }
    setSearchParams(next, { replace: true });
  };
  return (
    <Tabs value={tab} onValueChange={selectTab}>
      <TabsList className="h-8 w-full">
        <TabsTrigger value="all" className="flex-1" data-testid="inbox-tab-all">
          All{unread.data ? ` (${unread.data.unread})` : ''}
        </TabsTrigger>
        <TabsTrigger value="assignments" className="flex-1" data-testid="inbox-tab-assignments">
          Assignments
        </TabsTrigger>
        <TabsTrigger value="mentions" className="flex-1" data-testid="inbox-tab-mentions">
          Mentions
        </TabsTrigger>
        <TabsTrigger value="approvals" className="flex-1" data-testid="inbox-tab-approvals">
          Approvals
        </TabsTrigger>
        <TabsTrigger value="escalations" className="flex-1" data-testid="inbox-tab-escalations">
          Escalations
        </TabsTrigger>
      </TabsList>
      <TabsContent value="all" className="mt-4">
        <InboxListPanel tab="all" status={status} onStatusChange={setStatus} />
      </TabsContent>
      <TabsContent value="assignments" className="mt-4">
        <InboxListPanel tab="assignments" status={status} onStatusChange={setStatus} />
      </TabsContent>
      <TabsContent value="mentions" className="mt-4">
        <InboxListPanel tab="mentions" status={status} onStatusChange={setStatus} />
      </TabsContent>
      <TabsContent value="approvals" className="mt-4">
        <ApprovalsPanel selectedApprovalId={selectedApprovalId} />
      </TabsContent>
      <TabsContent value="escalations" className="mt-4">
        <InboxListPanel tab="escalations" status={status} onStatusChange={setStatus} />
      </TabsContent>
    </Tabs>
  );
}

function InboxListPanel({
  tab,
  status,
  onStatusChange,
}: {
  tab: Exclude<InboxTab, 'approvals'>;
  status: InboxStatus;
  onStatusChange: (status: InboxStatus) => void;
}) {
  const markAll = useMarkAllInboxRead();
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1 rounded-lg bg-muted p-0.5">
          <Button
            variant={status === 'unread' ? 'secondary' : 'ghost'}
            size="sm"
            className="h-7"
            aria-pressed={status === 'unread'}
            onClick={() => {
              onStatusChange('unread');
            }}
            data-testid="inbox-status-unread"
          >
            Unread
          </Button>
          <Button
            variant={status === 'history' ? 'secondary' : 'ghost'}
            size="sm"
            className="h-7"
            aria-pressed={status === 'history'}
            onClick={() => {
              onStatusChange('history');
            }}
            data-testid="inbox-status-history"
          >
            History
          </Button>
        </div>
        {status === 'unread' ? (
          <Button
            variant="ghost"
            size="sm"
            className="h-7 text-muted-foreground"
            disabled={markAll.isPending}
            onClick={() => {
              markAll.mutate();
            }}
            data-testid="inbox-mark-all-read"
          >
            Mark all read
          </Button>
        ) : null}
      </div>
      <InboxList kind={TAB_KINDS[tab]} status={status} />
    </div>
  );
}
