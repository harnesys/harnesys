import { useQuery } from '@tanstack/react-query';
import type { Agent } from '@/entities/agent';
import { memoryPromotionsQuery } from '@/shared/api';
import { studioFocusProjectId, useStudioLocation } from '@/shared/config/location';
import { PinsPanel } from './pins-panel';
import { PromotionsPanel } from './promotions-panel';
import { SemanticPanel } from './semantic-panel';

export function MemoryPane({ agent }: { agent: Agent }) {
  const { focus } = useStudioLocation();
  const orgId = studioFocusProjectId(focus) ?? agent.orgId;
  const promotions = useQuery(memoryPromotionsQuery(orgId, agent.id));
  const pending = promotions.data ?? [];
  const pendingFactIds = new Set(pending.map((promotion) => promotion.factId));
  return (
    <>
      <PromotionsPanel agent={agent} orgId={orgId} promotions={pending} />
      <PinsPanel agent={agent} />
      <SemanticPanel agent={agent} pendingPromotionFactIds={pendingFactIds} />
    </>
  );
}
