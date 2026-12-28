import type { BoardStatus } from '@harnesys/contracts';
import { RotateCcwIcon } from 'lucide-react';
import { useState } from 'react';
import { useIssueStore } from '@/entities/issue';
import { redispatchIssue } from '@/shared/api';
import { Button } from '@/shared/ui/button';
import { toast } from '@/shared/ui/toast';

export function IssueRedispatchButton({
  orgId,
  issueId,
  statuses,
  statusKey,
  readOnly,
  onDispatched,
}: {
  orgId: string;
  issueId: string;
  statuses: BoardStatus[];
  statusKey: string;
  readOnly: boolean;
  onDispatched: () => void;
}) {
  const category = statuses.find((status) => status.key === statusKey)?.category;
  const [pending, setPending] = useState(false);
  const redispatch = (): void => {
    setPending(true);
    void redispatchIssue(orgId, issueId)
      .then((result) => {
        useIssueStore.getState().upsert(result.issue);
        onDispatched();
        if (result.outcome === 'failed') {
          toast.add({
            title: 'Redispatch failed',
            description: result.message ?? 'Could not redispatch the issue',
            type: 'error',
          });
        } else if (result.outcome !== 'fired') {
          toast.add({
            title: 'Redispatch deferred',
            ...(result.message ? { description: result.message } : {}),
            type: 'info',
          });
        }
      })
      .catch((error: unknown) => {
        toast.add({
          title: 'Redispatch failed',
          description: error instanceof Error ? error.message : 'Could not redispatch the issue',
          type: 'error',
        });
      })
      .finally(() => setPending(false));
  };
  if (category !== 'started') {
    return null;
  }
  return (
    <Button
      variant="ghost"
      size="xs"
      className="w-full justify-start gap-1.5 font-normal text-xs"
      disabled={readOnly || pending}
      title="Force a fresh dispatch attempt for the assignee"
      data-testid={`issue-redispatch-${issueId}`}
      onClick={redispatch}
    >
      <RotateCcwIcon className="size-3.5 shrink-0" />
      {pending ? 'Redispatching…' : 'Redispatch'}
    </Button>
  );
}
