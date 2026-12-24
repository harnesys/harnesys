import type { InboxItem } from '@harnesys/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckIcon, XIcon } from 'lucide-react';
import { useState } from 'react';
import { inboxScopeKey } from '@/shared/api/inbox';
import {
  agentMemoryPromotionsQueryKey,
  approveMemoryPromotion,
  memoryPromotionsQuery,
  rejectMemoryPromotion,
} from '@/shared/api/memory';
import { relativeTimeText } from '@/shared/lib/relative-time';
import { Button } from '@/shared/ui/button';
import { Checkbox } from '@/shared/ui/checkbox';
import { Skeleton } from '@/shared/ui/skeleton';
import { toast } from '@/shared/ui/toast';

type Decision = 'approve' | 'reject';

export function MemoryPromotionHost({
  orgId,
  item,
  onClose,
}: {
  orgId: string;
  item: InboxItem;
  onClose: () => void;
}) {
  const agentId = item.sourceId ?? '';
  const queryClient = useQueryClient();
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const query = useQuery(memoryPromotionsQuery(orgId, agentId));
  const decide = useMutation({
    mutationFn: async ({ ids, decision }: { ids: string[]; decision: Decision }) => {
      for (const id of ids) {
        if (decision === 'approve') {
          await approveMemoryPromotion(orgId, agentId, id);
        } else {
          await rejectMemoryPromotion(orgId, agentId, id);
        }
      }
      return ids.length;
    },
    onSuccess: async (count, { ids, decision }) => {
      const remaining = Math.max(0, rows.length - ids.length);
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: agentMemoryPromotionsQueryKey(orgId, agentId),
        }),
        queryClient.invalidateQueries({ queryKey: inboxScopeKey(orgId) }),
      ]);
      setSelected(new Set());
      toast.add({
        title:
          decision === 'approve'
            ? `Approved ${count} ${count === 1 ? 'note' : 'notes'}`
            : `Rejected ${count} ${count === 1 ? 'note' : 'notes'}`,
      });
      if (remaining === 0) {
        onClose();
      }
    },
  });
  if (query.isPending) {
    return (
      <div className="flex flex-col gap-2" data-testid="inbox-memory-promotions-loading">
        <Skeleton className="h-16 w-full rounded-lg" />
        <Skeleton className="h-16 w-full rounded-lg" />
      </div>
    );
  }
  if (query.isError) {
    return (
      <p className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-[12px] text-destructive leading-relaxed">
        {query.error instanceof Error
          ? query.error.message
          : 'Pending memory promotions could not be loaded.'}
      </p>
    );
  }
  const rows = query.data ?? [];
  if (rows.length === 0) {
    return (
      <p
        className="rounded-md border border-dashed px-3 py-2 text-muted-foreground text-xs"
        data-testid="inbox-memory-promotions-empty"
      >
        All memory promotions are reviewed.
      </p>
    );
  }
  const selectedCount = rows.filter((row) => selected.has(row.id)).length;
  const allSelected = selectedCount === rows.length;
  const someSelected = selectedCount > 0 && !allSelected;
  const busy = decide.isPending;
  const toggle = (id: string) => {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };
  return (
    <div className="flex flex-col gap-3" data-testid="inbox-memory-promotions">
      <div className="flex items-center gap-2.5 rounded-md border border-amber-500/25 bg-amber-500/[0.04] px-3 py-2">
        <Checkbox
          id={`promotion-select-all-${item.id}`}
          checked={allSelected}
          indeterminate={someSelected}
          disabled={busy}
          onCheckedChange={(checked) => {
            setSelected(checked ? new Set(rows.map((row) => row.id)) : new Set());
          }}
        />
        <label
          htmlFor={`promotion-select-all-${item.id}`}
          className="flex-1 cursor-pointer text-[12px] text-foreground/90"
        >
          Select all ({rows.length})
        </label>
        <span className="font-mono text-[10px] text-muted-foreground/70 tabular-nums">
          {selectedCount} selected
        </span>
      </div>
      <ul className="flex flex-col gap-1.5">
        {rows.map((promotion) => {
          const checkboxId = `promotion-${item.id}-${promotion.id}`;
          const checked = selected.has(promotion.id);
          return (
            <li
              key={promotion.id}
              className="flex items-start gap-2.5 rounded-lg border px-3 py-2 transition-colors data-[selected=true]:border-amber-500/40 data-[selected=true]:bg-amber-500/[0.06]"
              data-selected={checked}
              data-testid={`inbox-memory-promotion-${promotion.id}`}
            >
              <Checkbox
                id={checkboxId}
                className="mt-0.5"
                checked={checked}
                disabled={busy}
                onCheckedChange={() => {
                  toggle(promotion.id);
                }}
              />
              <label
                htmlFor={checkboxId}
                className="flex min-w-0 flex-1 cursor-pointer flex-col gap-1"
              >
                <span className="inline-flex w-fit items-center gap-1.5 rounded-full bg-amber-500/12 px-2 py-0.5 font-mono text-[9px] text-amber-400/90 uppercase tracking-wide">
                  <span className="size-1.5 rounded-full bg-amber-400" aria-hidden="true" />
                  Not in agent memory yet
                </span>
                <span className="whitespace-pre-wrap text-[13px] text-foreground/90 leading-snug">
                  {promotion.text}
                </span>
                <span className="font-mono text-[10px] text-muted-foreground/60">
                  {relativeTimeText(promotion.createdAt)}
                </span>
              </label>
            </li>
          );
        })}
      </ul>
      <div className="flex flex-wrap items-center justify-end gap-2 border-t pt-3">
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={selectedCount === 0 || busy}
          onClick={() => {
            decide.mutate({ ids: [...selected], decision: 'reject' });
          }}
          data-testid="inbox-memory-promotion-reject"
        >
          <XIcon data-icon="inline-start" />
          {decide.isPending && decide.variables?.decision === 'reject'
            ? 'Rejecting…'
            : 'Reject selected'}
        </Button>
        <Button
          type="button"
          size="sm"
          disabled={selectedCount === 0 || busy}
          onClick={() => {
            decide.mutate({ ids: [...selected], decision: 'approve' });
          }}
          data-testid="inbox-memory-promotion-approve"
        >
          <CheckIcon data-icon="inline-start" />
          {decide.isPending && decide.variables?.decision === 'approve'
            ? 'Approving…'
            : 'Approve selected'}
        </Button>
      </div>
    </div>
  );
}
