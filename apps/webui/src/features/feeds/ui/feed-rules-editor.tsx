import type { FeedCatalogResponse, FeedRule, FeedRuleMatcher } from '@harnesys/contracts';
import { useQuery } from '@tanstack/react-query';
import { InfoIcon } from 'lucide-react';
import { useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useAgentStore } from '@/entities/agent';
import { useIssueBoardStore } from '@/entities/issue';
import { useProjects } from '@/entities/project';
import { orgActorsQuery } from '@/shared/api/actors';
import { workflowsQuery } from '@/shared/api/workflows';
import { useOrgId } from '@/shared/config/location';
import { Tabs, TabsList, TabsTrigger } from '@/shared/ui/tabs';
import {
  addMatcherValue,
  countMatcherValues,
  removeMatcherValue,
  setMatcherValues,
  toggleMatcherValue,
} from '../model/feed-rules-helpers';
import { EventTypesPicker } from './feed-rules-event-picker';
import {
  FacetChecklist,
  type FacetOption,
  MatcherSection,
  SeverityPicker,
} from './feed-rules-facet-fields';
import { TagTokenInput } from './feed-rules-tag-input';

type RuleMode = 'include' | 'exclude';

interface FacetData {
  projects: FacetOption[];
  boards: FacetOption[];
  workflows: FacetOption[];
  agents: FacetOption[];
  actors: FacetOption[];
  workflowsEmptyText: string;
  actorsEmptyText: string;
}

export function FeedRulesEditor({
  rule,
  onChange,
  catalog,
}: {
  rule: FeedRule;
  onChange: (rule: FeedRule) => void;
  catalog?: FeedCatalogResponse;
}) {
  const [mode, setMode] = useState<RuleMode>('include');
  const orgId = useOrgId() ?? '';
  const projects = useProjects().data ?? [];
  const agentItems = useAgentStore(
    useShallow((state) => state.items.filter((item) => item.orgId === orgId)),
  );
  const boardRecords = useIssueBoardStore(useShallow((state) => state.boards));
  const workflowsResult = useQuery({
    ...workflowsQuery(orgId),
    enabled: Boolean(orgId),
    staleTime: 30_000,
  });
  const actorsResult = useQuery({
    ...orgActorsQuery(orgId),
    enabled: Boolean(orgId),
  });
  let workflowsEmptyText = 'No workflows available.';
  if (workflowsResult.isPending && orgId) {
    workflowsEmptyText = 'Loading workflows…';
  } else if (workflowsResult.isError) {
    workflowsEmptyText = 'Could not load workflows.';
  }
  let actorsEmptyText = 'No actors available.';
  if (actorsResult.isPending && orgId) {
    actorsEmptyText = 'Loading actors…';
  } else if (actorsResult.isError) {
    actorsEmptyText = 'Could not load actors.';
  }
  const facets: FacetData = {
    projects: projects.map((project) => ({ id: project.id, label: project.name })),
    boards: boardRecords.map((board) => ({ id: board.id, label: board.name })),
    workflows: (workflowsResult.data ?? []).map((workflow) => ({
      id: workflow.id,
      label: workflow.name,
    })),
    agents: agentItems.map((agent) => ({ id: agent.id, label: agent.name })),
    actors: (actorsResult.data?.items ?? []).map((actor) => ({
      id: actor.id,
      label: actor.displayName,
      description: actor.kind + (actor.handle ? ` · @${actor.handle}` : ''),
    })),
    workflowsEmptyText,
    actorsEmptyText,
  };
  const matcher = rule[mode];
  const updateMatcher = (next: FeedRuleMatcher): void => {
    onChange({ ...rule, [mode]: next });
  };

  return (
    <div className="space-y-3" data-testid="feed-rules-editor">
      <div className="flex gap-2 rounded-lg border border-border bg-muted/30 px-2.5 py-2 text-muted-foreground text-xs leading-relaxed">
        <InfoIcon className="mt-0.5 size-3.5 shrink-0" aria-hidden />
        <p>
          All non-empty include groups must match; within a group any value matches. Excluded values
          always win. Empty include = everything.
        </p>
      </div>
      <Tabs
        value={mode}
        onValueChange={(value) => setMode(value === 'exclude' ? 'exclude' : 'include')}
      >
        <TabsList className="w-full">
          <TabsTrigger value="include" data-testid="feed-rules-tab-include">
            Include
            {countMatcherValues(rule.include) > 0 ? (
              <RuleCount value={countMatcherValues(rule.include)} />
            ) : null}
          </TabsTrigger>
          <TabsTrigger value="exclude" data-testid="feed-rules-tab-exclude">
            Exclude
            {countMatcherValues(rule.exclude) > 0 ? (
              <RuleCount value={countMatcherValues(rule.exclude)} />
            ) : null}
          </TabsTrigger>
        </TabsList>
      </Tabs>
      <p className="text-[11px] text-muted-foreground">
        {mode === 'include'
          ? 'Leave all groups empty to include every event. Groups you fill are combined with AND.'
          : 'Events matching any excluded value are removed from the feed.'}
      </p>

      <MatcherSection
        title="Event types"
        count={matcher.eventTypes.length}
        defaultOpen={matcher.eventTypes.length > 0 || mode === 'include'}
      >
        <EventTypesPicker
          catalog={catalog}
          selected={matcher.eventTypes}
          onChange={(values) => updateMatcher(setMatcherValues(matcher, 'eventTypes', values))}
        />
      </MatcherSection>

      <MatcherSection title="Severity" count={matcher.severities.length}>
        <SeverityPicker
          selected={matcher.severities}
          onToggle={(severity) =>
            updateMatcher(toggleMatcherValue(matcher, 'severities', severity))
          }
        />
      </MatcherSection>

      <MatcherSection title="Categories" count={matcher.categories.length}>
        <FacetChecklist
          options={
            catalog?.categories.map((category) => ({
              id: category.id,
              label: category.title,
              ...(category.description ? { description: category.description } : {}),
            })) ?? []
          }
          selected={matcher.categories}
          onToggle={(value) => updateMatcher(toggleMatcherValue(matcher, 'categories', value))}
          onSet={(values) => updateMatcher(setMatcherValues(matcher, 'categories', values))}
          emptyText={catalog ? 'No categories in the catalog.' : 'Loading catalog…'}
          testIdPrefix="feed-rules-category"
        />
      </MatcherSection>

      <MatcherSection title="Sources" count={matcher.sourceIds.length}>
        <FacetChecklist
          options={facets.projects}
          selected={matcher.sourceIds}
          onToggle={(value) => updateMatcher(toggleMatcherValue(matcher, 'sourceIds', value))}
          onSet={(values) => updateMatcher(setMatcherValues(matcher, 'sourceIds', values))}
          emptyText="No sources available."
          testIdPrefix="feed-rules-source"
        />
      </MatcherSection>

      <MatcherSection title="Agents" count={matcher.agentIds.length}>
        <FacetChecklist
          options={facets.agents}
          selected={matcher.agentIds}
          onToggle={(value) => updateMatcher(toggleMatcherValue(matcher, 'agentIds', value))}
          onSet={(values) => updateMatcher(setMatcherValues(matcher, 'agentIds', values))}
          emptyText="No agents available."
          testIdPrefix="feed-rules-agent"
        />
      </MatcherSection>

      <MatcherSection title="Actors" count={matcher.actorIds.length}>
        <FacetChecklist
          options={facets.actors}
          selected={matcher.actorIds}
          onToggle={(value) => updateMatcher(toggleMatcherValue(matcher, 'actorIds', value))}
          onSet={(values) => updateMatcher(setMatcherValues(matcher, 'actorIds', values))}
          emptyText={facets.actorsEmptyText}
          testIdPrefix="feed-rules-actor"
        />
      </MatcherSection>

      <MatcherSection title="Workflows" count={matcher.workflowIds.length}>
        <FacetChecklist
          options={facets.workflows}
          selected={matcher.workflowIds}
          onToggle={(value) => updateMatcher(toggleMatcherValue(matcher, 'workflowIds', value))}
          onSet={(values) => updateMatcher(setMatcherValues(matcher, 'workflowIds', values))}
          emptyText={facets.workflowsEmptyText}
          testIdPrefix="feed-rules-workflow"
        />
      </MatcherSection>

      <MatcherSection title="Boards" count={matcher.boardIds.length}>
        <FacetChecklist
          options={facets.boards}
          selected={matcher.boardIds}
          onToggle={(value) => updateMatcher(toggleMatcherValue(matcher, 'boardIds', value))}
          onSet={(values) => updateMatcher(setMatcherValues(matcher, 'boardIds', values))}
          emptyText="No boards available."
          testIdPrefix="feed-rules-board"
        />
      </MatcherSection>

      <MatcherSection title="Tags" count={matcher.tags.length}>
        <TagTokenInput
          values={matcher.tags}
          onAdd={(value) => updateMatcher(addMatcherValue(matcher, 'tags', value))}
          onRemove={(value) => updateMatcher(removeMatcherValue(matcher, 'tags', value))}
          testIdPrefix={`feed-rules-tags-${mode}`}
        />
      </MatcherSection>
    </div>
  );
}

function RuleCount({ value }: { value: number }) {
  return (
    <span className="ml-1 rounded-full bg-foreground/10 px-1.5 text-[10px] tabular-nums">
      {value}
    </span>
  );
}
