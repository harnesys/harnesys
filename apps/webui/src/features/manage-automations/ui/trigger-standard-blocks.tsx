import { useQuery } from '@tanstack/react-query';
import { ActorPicker, actorPickerGroups } from '@/entities/actor';
import { type Agent, topLevelAgents } from '@/entities/agent';
import type { TriggerStandardOverrides } from '@/features/manage-addons/lib/view-sections';
import { orgActorsQuery } from '@/shared/api';
import { cn } from '@/shared/lib/utils';
import { Button } from '@/shared/ui/button';
import { Field, FieldDescription, FieldLabel } from '@/shared/ui/field';
import { Input } from '@/shared/ui/input';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/shared/ui/select';
import { Textarea } from '@/shared/ui/textarea';

export function InstructionsBlock({
  standard,
  value,
  onChange,
}: {
  standard: TriggerStandardOverrides;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <Field>
      <FieldLabel htmlFor="addon-trigger-instructions">
        {standard.instructions?.label ?? 'Instructions'}
        {standard.instructions?.required ? <span className="text-destructive"> *</span> : null}
      </FieldLabel>
      <Textarea
        id="addon-trigger-instructions"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder="What the agent should do with the trigger data"
        className="min-h-20"
        data-testid="addon-trigger-instructions"
      />
      <FieldDescription>
        {standard.instructions?.help ??
          'Sent to the agent with every fired trigger, on top of the event data.'}
      </FieldDescription>
    </Field>
  );
}

export function NameAgentBlock({
  orgId,
  standard,
  label,
  agents,
  agentId,
  onLabel,
  onAgent,
}: {
  orgId: string;
  standard: TriggerStandardOverrides;
  label: string;
  agents: Agent[];
  agentId: string;
  onLabel: (value: string) => void;
  onAgent: (value: string) => void;
}) {
  const actorsQuery = useQuery(orgActorsQuery(orgId));
  const actorItems = actorsQuery.data?.items ?? [];
  const agentIds = new Set(topLevelAgents(agents).map((agent) => agent.id));
  const selectedActor = actorItems.find((actor) => actor.agentId === agentId) ?? null;
  const showAgent = standard.agent?.disabled !== true;
  return (
    <Field data-invalid={label.trim().length === 0 || undefined}>
      <FieldLabel htmlFor="addon-trigger-label">{standard.name?.label ?? 'Name'}</FieldLabel>
      <div
        className={cn(
          'grid items-start gap-1.5',
          showAgent && 'sm:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]',
        )}
      >
        <div className="flex min-w-0 flex-col gap-1">
          <span className="text-[11px] text-muted-foreground">
            {standard.name?.label ?? 'Name'}
          </span>
          <Input
            id="addon-trigger-label"
            value={label}
            placeholder="New Gmail message"
            aria-invalid={label.trim().length === 0 || undefined}
            onChange={(event) => onLabel(event.target.value)}
          />
        </div>
        {standard.agent?.disabled ? null : (
          <div className="flex min-w-0 flex-col gap-1">
            <span className="text-[11px] text-muted-foreground">
              {standard.agent?.label ?? 'Agent'}
            </span>
            <ActorPicker
              groups={actorPickerGroups(
                actorItems.filter(
                  (actor) =>
                    actor.kind === 'agent' && actor.agentId !== null && agentIds.has(actor.agentId),
                ),
              )}
              value={selectedActor}
              placeholder="Select agent"
              searchPlaceholder="Search agents"
              emptyText="No agents found"
              disabled={actorsQuery.isPending}
              testId="addon-trigger-agent"
              onSelect={(entry) => {
                if (entry.kind === 'actor' && entry.actor.agentId) {
                  onAgent(entry.actor.agentId);
                }
              }}
            />
          </div>
        )}
      </div>
      {standard.name?.help ? <FieldDescription>{standard.name.help}</FieldDescription> : null}
    </Field>
  );
}

export function ModeBlock({
  standard,
  modeItems,
  modeId,
  onChange,
}: {
  standard: TriggerStandardOverrides;
  modeItems: Array<{ value: string; label: string }>;
  modeId: string;
  onChange: (value: string) => void;
}) {
  return (
    <Field>
      <FieldLabel htmlFor="addon-trigger-mode">{standard.mode?.label ?? 'Mode'}</FieldLabel>
      <Select
        items={modeItems}
        value={modeId}
        onValueChange={(value) => {
          if (typeof value === 'string') {
            onChange(value);
          }
        }}
      >
        <SelectTrigger id="addon-trigger-mode" className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectGroup>
            {modeItems.map((item) => (
              <SelectItem key={item.value} value={item.value}>
                {item.label}
              </SelectItem>
            ))}
          </SelectGroup>
        </SelectContent>
      </Select>
      {standard.mode?.help ? <FieldDescription>{standard.mode.help}</FieldDescription> : null}
    </Field>
  );
}

export function ConnectionMissingBanner({ label, onOpen }: { label: string; onOpen: () => void }) {
  return (
    <div className="flex flex-col gap-2 rounded-lg border border-destructive/40 bg-destructive/5 p-3">
      <p className="text-destructive text-sm">
        Connect a {label} account on the add-on page first.
      </p>
      <Button type="button" variant="outline" size="sm" className="self-start" onClick={onOpen}>
        Open add-on
      </Button>
    </div>
  );
}
