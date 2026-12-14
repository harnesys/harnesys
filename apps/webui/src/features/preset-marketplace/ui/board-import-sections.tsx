import type {
  ActorPublic,
  BoardTransferActorRef,
  BoardTransferAgentRef,
  BoardTransferBoard,
  BoardTransferDepartmentRef,
  BoardTransferExecutionProfileRef,
  BoardTransferLabelRef,
} from '@harnesys/contracts';
import { ActorPicker, actorPickerGroups } from '@/entities/actor';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/shared/ui/select';
import {
  type BoardImportChoices,
  type BoardImportLabelTarget,
  type BoardImportProfileTarget,
  type BoardImportUnitTarget,
  CREATE_LABEL_VALUE,
} from '../model/board-import-mapping';
import { ImportRow, ImportSection, SourceRef } from './board-import-bits';

export interface BoardImportSectionsProps {
  board: BoardTransferBoard;
  choices: BoardImportChoices;
  activeActors: readonly ActorPublic[];
  agentActors: readonly ActorPublic[];
  labels: readonly BoardImportLabelTarget[];
  departments: readonly BoardImportUnitTarget[];
  profiles: readonly BoardImportProfileTarget[];
  onChange: (group: keyof BoardImportChoices, sourceId: string, value: string) => void;
}

export function BoardImportSections({
  board,
  choices,
  activeActors,
  agentActors,
  labels,
  departments,
  profiles,
  onChange,
}: BoardImportSectionsProps) {
  return (
    <>
      <ActorImportSection
        title="People and agents"
        hint="Assign and notify actions will point to the mapped teammate."
        refs={board.references.actors}
        actors={activeActors}
        choices={choices.actors}
        onChange={(sourceId, value) => onChange('actors', sourceId, value)}
      />
      <AgentImportSection
        agentActors={agentActors}
        choices={choices.agents}
        refs={board.references.agents}
        onChange={(sourceId, value) => onChange('agents', sourceId, value)}
      />
      <LabelImportSection
        labels={labels}
        refs={board.references.labels}
        choices={choices.labels}
        onChange={(sourceId, value) => onChange('labels', sourceId, value)}
      />
      <UnitImportSection
        departments={departments}
        refs={board.references.departments}
        choices={choices.departments}
        onChange={(sourceId, value) => onChange('departments', sourceId, value)}
      />
      <ProfileImportSection
        profiles={profiles}
        refs={board.references.executionProfiles}
        choices={choices.executionProfiles}
        onChange={(sourceId, value) => onChange('executionProfiles', sourceId, value)}
      />
    </>
  );
}

function ActorImportSection({
  title,
  hint,
  refs,
  actors,
  choices,
  onChange,
}: {
  title: string;
  hint: string;
  refs: readonly BoardTransferActorRef[];
  actors: readonly ActorPublic[];
  choices: Record<string, string>;
  onChange: (sourceId: string, value: string) => void;
}) {
  if (refs.length === 0) {
    return null;
  }
  const groups = actorPickerGroups(actors);
  return (
    <ImportSection title={title} hint={hint}>
      {refs.map((ref) => {
        const selected = actors.find((actor) => actor.id === choices[ref.id]) ?? null;
        return (
          <ImportRow
            key={ref.id}
            source={
              <SourceRef
                label={ref.displayName}
                detail={ref.kind === 'agent' ? 'agent' : 'person'}
                missing={ref.missing}
              />
            }
            control={
              <ActorPicker
                groups={groups}
                value={selected}
                placeholder="Select teammate"
                searchPlaceholder="Search people and agents"
                emptyText="No active people or agents"
                triggerClassName="h-7 min-h-0 py-0 text-xs"
                testId={`board-import-actor-${ref.id}`}
                onSelect={(entry) => {
                  if (entry.kind === 'actor') {
                    onChange(ref.id, entry.actor.id);
                  }
                }}
              />
            }
          />
        );
      })}
    </ImportSection>
  );
}

function AgentImportSection({
  refs,
  agentActors,
  choices,
  onChange,
}: {
  refs: readonly BoardTransferAgentRef[];
  agentActors: readonly ActorPublic[];
  choices: Record<string, string>;
  onChange: (sourceId: string, value: string) => void;
}) {
  if (refs.length === 0) {
    return null;
  }
  const groups = actorPickerGroups(agentActors);
  return (
    <ImportSection
      title="Agents"
      hint="Wake agent and redispatch actions will target the mapped agent."
    >
      {refs.map((ref) => {
        const selected = agentActors.find((actor) => actor.agentId === choices[ref.id]) ?? null;
        return (
          <ImportRow
            key={ref.id}
            source={
              <SourceRef
                label={ref.name}
                detail={ref.role && ref.role !== '' ? `agent · ${ref.role}` : 'agent'}
                missing={ref.missing}
              />
            }
            control={
              <ActorPicker
                groups={groups}
                value={selected}
                placeholder="Select agent"
                searchPlaceholder="Search agents"
                emptyText="No active agents"
                triggerClassName="h-7 min-h-0 py-0 text-xs"
                testId={`board-import-agent-${ref.id}`}
                onSelect={(entry) => {
                  if (entry.kind === 'actor' && entry.actor.agentId) {
                    onChange(ref.id, entry.actor.agentId);
                  }
                }}
              />
            }
          />
        );
      })}
    </ImportSection>
  );
}

function LabelImportSection({
  refs,
  labels,
  choices,
  onChange,
}: {
  refs: readonly BoardTransferLabelRef[];
  labels: readonly BoardImportLabelTarget[];
  choices: Record<string, string>;
  onChange: (sourceId: string, value: string) => void;
}) {
  if (refs.length === 0) {
    return null;
  }
  return (
    <ImportSection
      title="Labels"
      hint="Match an existing label or create it from the exported title and color."
    >
      {refs.map((ref) => {
        const value = choices[ref.id] ?? '';
        const items = [
          { value: CREATE_LABEL_VALUE, label: `Create "${ref.title}"` },
          ...labels.map((label) => ({ value: label.id, label: label.title })),
        ];
        return (
          <ImportRow
            key={ref.id}
            source={
              <span className="flex min-w-0 items-center gap-1.5">
                <span
                  aria-hidden="true"
                  className="size-2 shrink-0 rounded-full"
                  style={{ backgroundColor: ref.color }}
                />
                <span
                  className={
                    ref.missing === true
                      ? 'truncate text-amber-600 text-xs dark:text-amber-400'
                      : 'truncate text-xs'
                  }
                >
                  {ref.title}
                </span>
              </span>
            }
            control={
              <Select
                items={items}
                value={value === '' ? null : value}
                onValueChange={(next) => {
                  if (typeof next === 'string') {
                    onChange(ref.id, next);
                  }
                }}
              >
                <SelectTrigger size="sm" className="h-7 w-full text-xs">
                  <SelectValue placeholder="Map label" />
                </SelectTrigger>
                <SelectContent align="start">
                  {items.map((item) => (
                    <SelectItem key={item.value} value={item.value}>
                      {item.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            }
          />
        );
      })}
    </ImportSection>
  );
}

function UnitImportSection({
  refs,
  departments,
  choices,
  onChange,
}: {
  refs: readonly BoardTransferDepartmentRef[];
  departments: readonly BoardImportUnitTarget[];
  choices: Record<string, string>;
  onChange: (sourceId: string, value: string) => void;
}) {
  if (refs.length === 0) {
    return null;
  }
  const items = departments.map((department) => ({
    value: department.id,
    label: department.name,
  }));
  return (
    <ImportSection
      title="Units"
      hint="Assign and notify actions that target a unit will use the mapped unit."
    >
      {refs.map((ref) => (
        <ImportRow
          key={ref.id}
          source={<SourceRef label={ref.name} detail="unit" missing={ref.missing} />}
          control={
            <Select
              items={items}
              value={choices[ref.id] === '' ? null : (choices[ref.id] ?? null)}
              onValueChange={(next) => {
                if (typeof next === 'string') {
                  onChange(ref.id, next);
                }
              }}
            >
              <SelectTrigger size="sm" className="h-7 w-full text-xs">
                <SelectValue placeholder="Select unit" />
              </SelectTrigger>
              <SelectContent align="start">
                {items.map((item) => (
                  <SelectItem key={item.value} value={item.value}>
                    {item.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          }
        />
      ))}
    </ImportSection>
  );
}

function ProfileImportSection({
  refs,
  profiles,
  choices,
  onChange,
}: {
  refs: readonly BoardTransferExecutionProfileRef[];
  profiles: readonly BoardImportProfileTarget[];
  choices: Record<string, string>;
  onChange: (sourceId: string, value: string) => void;
}) {
  if (refs.length === 0) {
    return null;
  }
  const items = profiles.map((profile) => ({ value: profile.id, label: profile.name }));
  return (
    <ImportSection
      title="Execution profiles"
      hint="Assign actions with a specific execution profile will run on the mapped profile."
    >
      {refs.map((ref) => (
        <ImportRow
          key={ref.id}
          source={<SourceRef label={ref.name} detail="profile" missing={ref.missing} />}
          control={
            <Select
              items={items}
              value={choices[ref.id] === '' ? null : (choices[ref.id] ?? null)}
              onValueChange={(next) => {
                if (typeof next === 'string') {
                  onChange(ref.id, next);
                }
              }}
            >
              <SelectTrigger size="sm" className="h-7 w-full text-xs">
                <SelectValue placeholder="Select profile" />
              </SelectTrigger>
              <SelectContent align="start">
                {items.map((item) => (
                  <SelectItem key={item.value} value={item.value}>
                    {item.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          }
        />
      ))}
    </ImportSection>
  );
}
