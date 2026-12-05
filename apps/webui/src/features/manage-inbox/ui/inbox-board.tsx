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

const TABS: readonly { value: InboxTab; label: string; kind: InboxItemKind | undefined }[] = [
  { value: 'all', label: 'All', kind: undefined },
  { value: 'assignments', label: 'Assignments', kind: 'assignment' },
  { value: 'mentions', label: 'Mentions', kind: 'mention' },
  { value: 'approvals', label: 'Approvals', kind: 'approval' },
  { value: 'escalations', label: 'Escalations', kind: 'escalation' },
];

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
  const counts = {
    all: useInboxUnread(orgId).data?.unread,
    assignments: useInboxUnread(orgId, 'assignment').data?.unread,
    mentions: useInboxUnread(orgId, 'mention').data?.unread,
    approvals: useInboxUnread(orgId, 'approval').data?.unread,
    escalations: useInboxUnread(orgId, 'escalation').data?.unread,
  };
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
        {TABS.map((entry) => {
          const count = counts[entry.value];
          return (
            <TabsTrigger
              key={entry.value}
              value={entry.value}
              className="flex-1"
              data-testid={`inbox-tab-${entry.value}`}
            >
              {entry.label}
              {count === undefined ? null : (
                <span className="text-muted-foreground tabular-nums">({count})</span>
              )}
            </TabsTrigger>
          );
        })}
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
  const kind = TABS.find((entry) => entry.value === tab)?.kind;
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
      <InboxList kind={kind} status={status} />
    </div>
  );
}
