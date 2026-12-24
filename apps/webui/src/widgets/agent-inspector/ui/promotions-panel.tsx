import { useMutation, useQueryClient } from '@tanstack/react-query';
import { CheckIcon, XIcon } from 'lucide-react';
import type { Agent } from '@/entities/agent';
import {
  agentMemoryPromotionsQueryKey,
  approveMemoryPromotion,
  type MemoryPromotionRow,
  rejectMemoryPromotion,
} from '@/shared/api';
import { inboxScopeKey } from '@/shared/api/inbox';
import { useOrgId } from '@/shared/config/location';
import { relativeTimeText } from '@/shared/lib/relative-time';
import { Button } from '@/shared/ui/button';
import { toast } from '@/shared/ui/toast';
import { Section } from './section';

type Decision = 'approve' | 'reject';

export function PromotionsPanel({
  agent,
  orgId,
  promotions,
}: {
  agent: Agent;
  orgId: string;
  promotions: MemoryPromotionRow[];
}) {
  const queryClient = useQueryClient();
  const inboxOrgId = useOrgId();
  const decide = useMutation({
    mutationFn: ({ id, decision }: { id: string; decision: Decision }) =>
      decision === 'approve'
        ? approveMemoryPromotion(orgId, agent.id, id)
        : rejectMemoryPromotion(orgId, agent.id, id),
    onSuccess: async (_result, { decision }) => {
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: agentMemoryPromotionsQueryKey(orgId, agent.id),
        }),
        inboxOrgId
          ? queryClient.invalidateQueries({ queryKey: inboxScopeKey(inboxOrgId) })
          : Promise.resolve(),
      ]);
      toast.add({
        title: decision === 'approve' ? 'Added to agent memory' : 'Promotion rejected',
      });
    },
  });
  if (promotions.length === 0) {
    return null;
  }
  const pendingId = decide.isPending ? decide.variables?.id : undefined;
  return (
    <Section label="Pending promotions" hint={String(promotions.length)}>
      <div className="flex flex-col gap-1.5" data-testid="memory-promotion-list">
        {promotions.map((promotion) => {
          const busy = decide.isPending;
          const current = pendingId === promotion.id;
          return (
            <article
              key={promotion.id}
              className="flex flex-col gap-2 rounded-lg border border-amber-500/25 bg-amber-500/[0.04] px-2.5 py-2"
              data-testid={`memory-promotion-${promotion.id}`}
            >
              <div className="flex flex-col gap-1">
                <span className="inline-flex w-fit items-center gap-1.5 rounded-full bg-amber-500/12 px-2 py-0.5 font-mono text-[9px] text-amber-400/90 uppercase tracking-wide">
                  <span className="size-1.5 rounded-full bg-amber-400" aria-hidden="true" />
                  Not in agent memory yet
                </span>
                <p className="whitespace-pre-wrap text-[12px] text-foreground/90 leading-snug">
                  {promotion.text}
                </p>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[10px] text-muted-foreground/60">
                  {relativeTimeText(promotion.createdAt)}
                </span>
                <div className="flex items-center gap-1">
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    disabled={busy}
                    onClick={() => {
                      decide.mutate({ id: promotion.id, decision: 'reject' });
                    }}
                  >
                    <XIcon />
                    {current && decide.variables?.decision === 'reject' ? 'Rejecting…' : 'Reject'}
                  </Button>
                  <Button
                    type="button"
                    size="xs"
                    disabled={busy}
                    onClick={() => {
                      decide.mutate({ id: promotion.id, decision: 'approve' });
                    }}
                  >
                    <CheckIcon />
                    {current && decide.variables?.decision === 'approve' ? 'Approving…' : 'Approve'}
                  </Button>
                </div>
              </div>
            </article>
          );
        })}
      </div>
    </Section>
  );
}
