import { useQuery } from '@tanstack/react-query';
import { PlusIcon } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import type { Agent } from '@/entities/agent';
import { useSessionStore } from '@/entities/session';
import { useSelectedThread } from '@/features/desk';
import { memoryPromotionsQuery } from '@/shared/api';
import { studioFocusProjectId, useStudioLocation } from '@/shared/config/location';
import { Button } from '@/shared/ui/button';
import { Skeleton } from '@/shared/ui/skeleton';
import { ToggleGroup, ToggleGroupItem } from '@/shared/ui/toggle-group';
import {
  indexHintOf,
  indexStateOf,
  MEMORY_TABS,
  type MemoryTab,
  memoryRowsForTab,
} from './memory-pane-model';
import { useAgentPins, useAgentSemantic } from './memory-pane-queries';
import { MemoryRow } from './memory-row';
import { PromotionsPanel } from './promotions-panel';
import { Section, SectionEmpty } from './section';
import { TriagePanel } from './triage-panel';

export function MemoryPane({ agent }: { agent: Agent }) {
  const { orgId, focus } = useStudioLocation();
  const projectId = studioFocusProjectId(focus);
  const promotionsOrgId = projectId ?? agent.orgId;
  const thread = useSelectedThread();
  const [tab, setTab] = useState<MemoryTab>('all');
  const streaming = useSessionStore(
    (state) => thread !== null && Boolean(state.activeRuns[thread.id]),
  );
  const promotions = useQuery(memoryPromotionsQuery(promotionsOrgId, agent.id));
  const pins = useAgentPins({ agent, projectId, streaming });
  const semantic = useAgentSemantic({
    agent,
    projectId,
    orgId,
    threadId: thread?.id ?? null,
    streaming,
  });
  const promotionsData = promotions.data ?? [];
  const pendingFactIds = new Set(promotionsData.map((promotion) => promotion.factId));
  const counts: Record<MemoryTab, number> = {
    pins: pins.pins.length,
    all: semantic.rows.length,
    long: semantic.rows.filter((row) => row.scope === 'long').length,
    session: semantic.rows.filter((row) => row.scope === 'session').length,
  };
  const rows = memoryRowsForTab(tab, semantic.rows);
  const activePending = tab === 'pins' ? pins.isPending : semantic.isPending;

  let content: ReactNode;
  if (activePending) {
    content = (
      <div className="flex flex-col gap-1 px-1.5">
        <Skeleton className="h-8 w-full" />
        <Skeleton className="h-8 w-full" />
      </div>
    );
  } else if (tab === 'pins') {
    content =
      pins.pins.length === 0 ? (
        <SectionEmpty>No pins yet.</SectionEmpty>
      ) : (
        <div className="flex flex-col gap-0.5">
          {pins.pins.map((pin) => (
            <MemoryRow
              key={pin.key}
              title={pin.key}
              text={pin.text}
              source={pin.source}
              updatedAt={pin.updatedAt}
              busy={pins.busy}
              testId={`pin-${pin.key}`}
              onEdit={() => pins.edit(pin)}
              onDelete={() => pins.remove(pin.key)}
            />
          ))}
        </div>
      );
  } else if (rows.length === 0) {
    content = <SectionEmpty>No memory recorded for this scope.</SectionEmpty>;
  } else {
    content = (
      <div className="flex flex-col gap-0.5">
        {rows.map((row) => {
          const title = row.key ?? row.id.slice(0, 8);
          const indexState = indexStateOf(row, semantic.embedModel);
          const indexing =
            semantic.reindexPendingId === row.id ||
            (semantic.indexingProgress !== undefined && indexState !== 'indexed');
          return (
            <MemoryRow
              key={row.id}
              title={title}
              text={row.text}
              source={row.source}
              updatedAt={row.updatedAt}
              badge={row.scope}
              busy={semantic.busy}
              testId={`semantic-${row.id}`}
              indexState={indexState}
              pendingPromotion={pendingFactIds.has(row.id)}
              indexHint={indexHintOf(indexState, row, semantic.embedModel)}
              indexing={indexing}
              onEdit={() => semantic.edit(row)}
              onDelete={() => semantic.remove(row)}
              {...(indexState !== 'indexed' && semantic.embedModel !== null
                ? { onReindex: () => semantic.reindex(row.id) }
                : {})}
            />
          );
        })}
      </div>
    );
  }

  const pinTab = tab === 'pins';
  const addBusy = pinTab ? pins.busy : semantic.busy;
  return (
    <>
      <PromotionsPanel agent={agent} orgId={promotionsOrgId} promotions={promotionsData} />
      <Section
        label="Memory"
        hint={streaming ? 'live' : undefined}
        action={
          <Button
            variant="ghost"
            size="xs"
            aria-label={pinTab ? 'Add pin' : 'Add memory'}
            className="text-muted-foreground"
            disabled={!projectId || addBusy}
            onClick={() => {
              if (pinTab) {
                pins.add();
                return;
              }
              semantic.add(tab === 'all' ? 'long' : tab);
            }}
          >
            <PlusIcon />
            {pinTab ? 'Add pin' : 'Add memory'}
          </Button>
        }
      >
        <ToggleGroup
          variant="segment"
          size="sm"
          className="w-full data-[variant=segment]:max-w-none"
          value={[tab]}
          onValueChange={(value) => {
            const next = value[0];
            if (next === 'pins' || next === 'all' || next === 'long' || next === 'session') {
              setTab(next);
            }
          }}
        >
          {MEMORY_TABS.map((item) => (
            <ToggleGroupItem
              key={item.value}
              value={item.value}
              className="min-w-0 flex-1 gap-1 px-1 text-[11px]"
            >
              {item.label}
              {counts[item.value] > 0 ? (
                <span className="rounded-full bg-muted px-1.5 font-mono font-normal text-[10px] text-muted-foreground tabular-nums">
                  {counts[item.value]}
                </span>
              ) : null}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        {content}
      </Section>
      <TriagePanel agent={agent} streaming={streaming} />
    </>
  );
}
