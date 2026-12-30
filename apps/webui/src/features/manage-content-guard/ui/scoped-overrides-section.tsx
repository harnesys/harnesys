// biome-ignore-all lint/style/noExcessiveLinesPerFile: scoped guard policy override editor
import type { OrgTool } from '@harnesys/contracts';
import {
  DEFAULT_GUARD_POLICY,
  type GuardPolicy,
  type GuardPolicyOverride,
  type GuardPolicyPatch,
  type GuardScopeKind,
  type GuardScopeTarget,
  type GuardSeam,
  type GuardSeamsPatch,
  type GuardToolMode,
} from '@harnesys/contracts';
import { useQuery } from '@tanstack/react-query';
import { PlusIcon, Trash2Icon } from 'lucide-react';
import { listAutomations, listThreads, orgScopedAgentsQuery } from '@/shared/api';
import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger } from '@/shared/ui/select';
import { SettingsSection } from '@/shared/ui/settings-kit';
import { GuardToolsField } from './guard-tools-field';

const SEAMS: readonly { id: GuardSeam; label: string }[] = [
  { id: 'tool_output', label: 'Tool output' },
  { id: 'external_event', label: 'Inbound messages' },
  { id: 'trigger_event', label: 'Trigger events' },
  { id: 'memory_fact', label: 'Memory facts' },
  { id: 'skill', label: 'Skills' },
];

export function ScopedOverridesSection({
  orgId,
  policy,
  update,
  tools,
}: {
  orgId: string;
  policy: GuardPolicy;
  update: (patch: Partial<GuardPolicy>) => void;
  tools: readonly OrgTool[];
}) {
  const agents = useQuery(orgScopedAgentsQuery(orgId));
  const automations = useQuery({
    queryKey: ['automations', orgId, 'active'],
    queryFn: () => listAutomations(orgId),
    enabled: Boolean(orgId),
  });
  const threads = useQuery({
    queryKey: ['content-guard', orgId, 'threads'],
    queryFn: () => listThreads(orgId),
    enabled: Boolean(orgId),
  });

  const targetOptions = {
    agent: (agents.data?.items ?? []).map((agent) => ({ id: agent.id, label: agent.name })),
    trigger: (automations.data ?? []).map((item) => ({
      id: item.id,
      label: `${item.label} (${item.kind})`,
    })),
    thread: (threads.data ?? []).map((thread) => ({ id: thread.id, label: thread.title })),
  };

  const add = (): void => {
    const kind = defaultKind(targetOptions);
    const target = defaultTarget(kind, targetOptions);
    if (target === null) {
      return;
    }
    update({
      overrides: [...policy.overrides, { id: crypto.randomUUID(), target, patch: {} }],
    });
  };

  const changeOverride = (id: string, patch: GuardPolicyPatch): void => {
    update({
      overrides: policy.overrides.map((entry) => (entry.id === id ? { ...entry, patch } : entry)),
    });
  };

  const remove = (id: string): void => {
    update({ overrides: policy.overrides.filter((entry) => entry.id !== id) });
  };

  return (
    <SettingsSection
      label="Scoped overrides"
      description="Override the organization policy for a specific agent, trigger instance, or thread. Precedence: organization → agent → trigger → thread. A trigger override also covers runs started by that trigger, including tool output, memory, and skills; flagged trigger or inbound events are always blocked in enforce mode."
      testId="content-guard-overrides"
    >
      {policy.overrides.length === 0 ? (
        <p className="text-muted-foreground text-xs" data-testid="content-guard-overrides-empty">
          No overrides. Every run and event uses the organization policy above.
        </p>
      ) : (
        policy.overrides.map((override) => (
          <OverrideCard
            key={override.id}
            override={override}
            targetOptions={targetOptions}
            tools={tools}
            onChangeTarget={(target) =>
              update({
                overrides: policy.overrides.map((entry) =>
                  entry.id === override.id ? { ...entry, target } : entry,
                ),
              })
            }
            onChangePatch={(patch) => changeOverride(override.id, patch)}
            onRemove={() => remove(override.id)}
          />
        ))
      )}
      <div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          data-testid="content-guard-override-add"
          onClick={add}
        >
          <PlusIcon className="size-3.5" />
          Add override
        </Button>
      </div>
    </SettingsSection>
  );
}

function OverrideCard({
  override,
  targetOptions,
  tools,
  onChangeTarget,
  onChangePatch,
  onRemove,
}: {
  override: GuardPolicyOverride;
  targetOptions: Record<GuardScopeKind, Array<{ id: string; label: string }>>;
  tools: readonly OrgTool[];
  onChangeTarget: (target: GuardScopeTarget) => void;
  onChangePatch: (patch: GuardPolicyPatch) => void;
  onRemove: () => void;
}) {
  const patch = override.patch;
  const target = override.target;
  const options = targetOptions[target.kind];
  const currentId = targetIdOf(target);
  const setPatch = (next: GuardPolicyPatch): void => {
    onChangePatch(prunePatch(next));
  };
  return (
    <div
      className="flex flex-col gap-2 rounded-lg border p-3"
      data-testid={`content-guard-override-${override.id}`}
    >
      <div className="flex flex-wrap items-center gap-2">
        <Select
          value={target.kind}
          onValueChange={(kind) => {
            const nextKind = kind as GuardScopeKind;
            const next = defaultTarget(nextKind, targetOptions);
            if (next !== null) {
              onChangeTarget(next);
            }
          }}
        >
          <SelectTrigger
            className="w-36"
            data-testid={`content-guard-override-kind-${override.id}`}
          >
            <span>{targetLabel(target.kind)}</span>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="agent">Agent</SelectItem>
            <SelectItem value="trigger">Trigger</SelectItem>
            <SelectItem value="thread">Thread</SelectItem>
          </SelectContent>
        </Select>
        <Select
          value={currentId}
          onValueChange={(id) => {
            if (id === null) {
              return;
            }
            if (target.kind === 'agent') {
              onChangeTarget({ kind: 'agent', agentId: id });
            } else if (target.kind === 'trigger') {
              onChangeTarget({ kind: 'trigger', triggerId: id });
            } else {
              onChangeTarget({ kind: 'thread', threadId: id });
            }
          }}
        >
          <SelectTrigger
            className="min-w-56 flex-1"
            data-testid={`content-guard-override-target-${override.id}`}
          >
            <span>
              {options.find((option) => option.id === currentId)?.label ?? 'Select target'}
            </span>
          </SelectTrigger>
          <SelectContent>
            {options.map((option) => (
              <SelectItem key={option.id} value={option.id}>
                {option.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button
          type="button"
          variant="ghost"
          size="xs"
          aria-label="Remove override"
          data-testid={`content-guard-override-remove-${override.id}`}
          onClick={onRemove}
        >
          <Trash2Icon className="size-3.5" />
        </Button>
      </div>

      <div className="grid gap-2 sm:grid-cols-2">
        <TriSelect
          label="Guard enabled"
          value={boolValue(patch.enabled)}
          onChange={(value) => setPatch({ ...patch, enabled: parseBool(value) })}
          options={[
            ['', 'Inherit'],
            ['true', 'Enabled'],
            ['false', 'Disabled'],
          ]}
        />
        <SelectField
          label="Mode"
          value={patch.mode ?? ''}
          onChange={(value) =>
            setPatch({
              ...patch,
              mode: value === 'dry_run' || value === 'enforce' ? value : undefined,
            })
          }
          options={[
            ['', 'Inherit'],
            ['dry_run', 'Dry run'],
            ['enforce', 'Enforce'],
          ]}
        />
        <SelectField
          label="On hit"
          value={patch.onHit ?? ''}
          onChange={(value) =>
            setPatch({
              ...patch,
              onHit: value === 'tag' || value === 'quarantine' ? value : undefined,
            })
          }
          options={[
            ['', 'Inherit'],
            ['tag', 'Tag'],
            ['quarantine', 'Quarantine'],
          ]}
        />
        <div className="flex flex-col gap-1">
          <span className="font-medium text-xs">Threshold (%)</span>
          <Input
            type="number"
            min={0}
            max={100}
            className="h-8"
            value={patch.threshold === undefined ? '' : Math.round(patch.threshold * 100)}
            placeholder="Inherit"
            onChange={(event) => {
              const raw = event.target.value;
              setPatch({
                ...patch,
                threshold: raw === '' ? undefined : Math.max(0, Math.min(1, Number(raw) / 100)),
              });
            }}
          />
        </div>
      </div>

      <div className="grid gap-2 sm:grid-cols-5">
        {SEAMS.map((seam) => (
          <TriSelect
            key={seam.id}
            label={seam.label}
            value={boolValue(patch.seams?.[seam.id])}
            onChange={(value) =>
              setPatch({
                ...patch,
                seams: { ...(patch.seams ?? {}), [seam.id]: parseBool(value) },
              })
            }
            options={[
              ['', 'Inherit'],
              ['true', 'On'],
              ['false', 'Off'],
            ]}
          />
        ))}
      </div>

      <div className="flex flex-col gap-2">
        <SelectField
          label="Tool scope"
          value={patch.tools?.mode ?? ''}
          onChange={(value) => {
            const mode = parseToolMode(value);
            if (mode === undefined) {
              setPatch({ ...patch, tools: undefined });
              return;
            }
            setPatch({
              ...patch,
              tools: {
                mode,
                names:
                  patch.tools?.names ??
                  (mode === 'except' ? [...DEFAULT_GUARD_POLICY.tools.names] : []),
              },
            });
          }}
          options={[
            ['', 'Inherit'],
            ['all', 'All tools'],
            ['only', 'Only these tools'],
            ['except', 'All except these tools'],
          ]}
        />
        {patch.tools === undefined ? null : (
          <GuardToolsField
            testId={`content-guard-override-tools-${override.id}`}
            mode={patch.tools.mode}
            names={patch.tools.names}
            tools={tools}
            onChange={(names) =>
              setPatch({
                ...patch,
                tools: { ...(patch.tools ?? { mode: 'only', names: [] }), names },
              })
            }
          />
        )}
      </div>
    </div>
  );
}

function SelectField({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: ReadonlyArray<readonly [string, string]>;
}) {
  return (
    <div className="flex flex-col gap-1">
      <span className="font-medium text-xs">{label}</span>
      <Select
        value={value === '' ? '__inherit__' : value}
        onValueChange={(next) => onChange(next === '__inherit__' ? '' : (next ?? ''))}
      >
        <SelectTrigger className="h-8 w-full">
          <span>{options.find(([item]) => item === value)?.[1] ?? 'Inherit'}</span>
        </SelectTrigger>
        <SelectContent>
          {options.map(([item, itemLabel]) => (
            <SelectItem key={item} value={item === '' ? '__inherit__' : item}>
              {itemLabel}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

function TriSelect(props: Parameters<typeof SelectField>[0]) {
  return <SelectField {...props} />;
}

function defaultKind(
  options: Record<GuardScopeKind, Array<{ id: string; label: string }>>,
): GuardScopeKind {
  if (options.agent.length > 0) {
    return 'agent';
  }
  if (options.trigger.length > 0) {
    return 'trigger';
  }
  return 'thread';
}

function targetIdOf(target: GuardScopeTarget): string {
  if (target.kind === 'agent') {
    return target.agentId;
  }
  if (target.kind === 'trigger') {
    return target.triggerId;
  }
  return target.threadId;
}

function defaultTarget(
  kind: GuardScopeKind,
  options: Record<GuardScopeKind, Array<{ id: string; label: string }>>,
): GuardScopeTarget | null {
  const id = options[kind][0]?.id;
  if (id === undefined) {
    return null;
  }
  if (kind === 'agent') {
    return { kind: 'agent', agentId: id };
  }
  if (kind === 'trigger') {
    return { kind: 'trigger', triggerId: id };
  }
  return { kind: 'thread', threadId: id };
}

function targetLabel(kind: GuardScopeKind): string {
  if (kind === 'agent') {
    return 'Agent';
  }
  if (kind === 'trigger') {
    return 'Trigger';
  }
  return 'Thread';
}

function boolValue(value: boolean | undefined): string {
  if (value === undefined) {
    return '';
  }
  return value ? 'true' : 'false';
}

function parseBool(value: string): boolean | undefined {
  return value === '' ? undefined : value === 'true';
}

function parseToolMode(value: string): GuardToolMode | undefined {
  return value === 'all' || value === 'only' || value === 'except' ? value : undefined;
}

function prunePatch(patch: GuardPolicyPatch): GuardPolicyPatch {
  const next: GuardPolicyPatch = { ...patch };
  if (next.enabled === undefined) {
    delete next.enabled;
  }
  if (next.mode === undefined) {
    delete next.mode;
  }
  if (next.onHit === undefined) {
    delete next.onHit;
  }
  if (next.threshold === undefined || !Number.isFinite(next.threshold)) {
    delete next.threshold;
  }
  if (next.tools === undefined) {
    delete next.tools;
  }
  if (next.seams !== undefined) {
    const seams: GuardSeamsPatch = {};
    for (const seam of SEAMS) {
      const value = next.seams[seam.id];
      if (value !== undefined) {
        seams[seam.id] = value;
      }
    }
    if (Object.keys(seams).length > 0) {
      next.seams = seams;
    } else {
      delete next.seams;
    }
  }
  return next;
}
