import { useQuery } from '@tanstack/react-query';
import { Controller, type UseFormReturn } from 'react-hook-form';
import { useShallow } from 'zustand/react/shallow';
import { ActorPicker, actorPickerGroups } from '@/entities/actor';
import type { Agent } from '@/entities/agent';
import { useDepartmentStore } from '@/entities/department';
import { orgActorsQuery } from '@/shared/api';
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from '@/shared/ui/field';
import { Input } from '@/shared/ui/input';
import { Switch } from '@/shared/ui/switch';
import { Textarea } from '@/shared/ui/textarea';
import type { AgentFieldsInput, AgentFieldsOutput } from '../model/agent-fields';
import { AgentAvatarPreviewField, AgentAvatarSettings } from './agent-avatar-fields';
import { AgentBudgetFields } from './agent-budget-fields';

type AgentFieldsForm = UseFormReturn<AgentFieldsInput, unknown, AgentFieldsOutput>;
export function AgentIdentityPane({
  form,
  orgId,
  agent,
}: {
  form: AgentFieldsForm;
  orgId: string;
  agent: Agent | null;
}) {
  const departments = useDepartmentStore(useShallow((state) => state.inOrg(orgId)));
  const actorsQuery = useQuery(orgActorsQuery(orgId));
  const ownerOptions = (actorsQuery.data?.items ?? []).filter(
    (actor) => actor.kind === 'user' && actor.status === 'active',
  );
  const ownerGroups = actorPickerGroups(ownerOptions);
  const unitOptions = departments.map((department) => ({
    id: department.id,
    name: department.name,
    departmentKind: department.kind,
    leadName: department.lead?.displayName ?? null,
  }));
  return (
    <FieldGroup className="min-h-0 flex-1 gap-3 max-sm:flex-none">
      <div className="shrink-0 rounded-xl border border-border/70 bg-gradient-to-br from-muted/50 via-muted/15 to-transparent p-4">
        <div className="flex flex-col gap-4 sm:flex-row">
          <AgentAvatarPreviewField form={form} />
          <div className="min-w-0 flex-1 space-y-3">
            <div className="grid gap-3 sm:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
              <Controller
                control={form.control}
                name="name"
                render={({ field, fieldState }) => (
                  <Field data-invalid={fieldState.invalid || undefined}>
                    <FieldLabel htmlFor="agent-name">Name</FieldLabel>
                    <Input
                      id="agent-name"
                      className="h-9 font-medium text-sm"
                      placeholder="Orion"
                      aria-invalid={fieldState.invalid || undefined}
                      value={field.value}
                      onChange={field.onChange}
                      onBlur={field.onBlur}
                      name={field.name}
                      ref={field.ref}
                    />
                    {fieldState.error ? <FieldError>{fieldState.error.message}</FieldError> : null}
                  </Field>
                )}
              />
              <Controller
                control={form.control}
                name="role"
                render={({ field }) => (
                  <Field>
                    <FieldLabel htmlFor="agent-role">Role</FieldLabel>
                    <Input
                      id="agent-role"
                      className="h-9"
                      placeholder="Staff Engineer"
                      value={field.value}
                      onChange={field.onChange}
                      onBlur={field.onBlur}
                      name={field.name}
                      ref={field.ref}
                    />
                  </Field>
                )}
              />
            </div>
            <div className="grid gap-3 sm:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
              <Controller
                control={form.control}
                name="departmentId"
                render={({ field }) => (
                  <Field>
                    <FieldLabel>Primary unit</FieldLabel>
                    <ActorPicker
                      groups={actorPickerGroups([], unitOptions)}
                      unitValue={unitOptions.find((unit) => unit.id === field.value) ?? null}
                      placeholder="No department"
                      searchPlaceholder="Search units"
                      emptyText="No matching units"
                      testId="agent-department-picker"
                      clear={{
                        label: 'No department',
                        checked: !field.value,
                        onClear: () => field.onChange(null),
                      }}
                      onSelect={(entry) => {
                        if (entry.kind === 'unit') {
                          field.onChange(entry.id);
                        }
                      }}
                    />
                    <FieldDescription className="text-[11px] leading-snug">
                      Sets the primary unit. Secondary memberships live in Organization → Structure.
                    </FieldDescription>
                  </Field>
                )}
              />
              <Controller
                control={form.control}
                name="ownerActorId"
                render={({ field }) => {
                  const selected =
                    (field.value ? ownerOptions.find((actor) => actor.id === field.value) : null) ??
                    (field.value && agent?.owner?.id === field.value ? agent.owner : null);
                  return (
                    <Field>
                      <FieldLabel>Owner</FieldLabel>
                      <ActorPicker
                        groups={ownerGroups}
                        value={selected}
                        placeholder="Select owner"
                        searchPlaceholder="Search people"
                        emptyText="No active people"
                        testId="agent-owner-picker"
                        clear={{
                          label: 'No owner',
                          checked: !selected,
                          onClear: () => field.onChange(null),
                        }}
                        onSelect={(entry) => {
                          if (entry.kind === 'actor') {
                            field.onChange(entry.actor.id);
                          }
                        }}
                      />
                      {selected?.status === 'departed' ? (
                        <span className="text-[10px] text-status-warn leading-snug">
                          Owner departed; pick an active person.
                        </span>
                      ) : null}
                    </Field>
                  );
                }}
              />
            </div>
          </div>
        </div>
        <AgentAvatarSettings form={form} />
      </div>
      <Controller
        control={form.control}
        name="instructions"
        render={({ field }) => (
          <Field className="min-h-0 flex-1 max-sm:flex-none">
            <FieldLabel htmlFor="agent-instructions" className="shrink-0">
              Instructions
            </FieldLabel>
            <div className="min-h-0 flex-1 max-sm:flex-none">
              <Textarea
                id="agent-instructions"
                placeholder="System prompt for this agent"
                className="field-sizing-fixed h-full min-h-48 resize-none overflow-y-auto text-xs leading-relaxed sm:min-h-0"
                value={field.value}
                onChange={field.onChange}
                onBlur={field.onBlur}
                name={field.name}
                ref={field.ref}
              />
            </div>
            <p className="shrink-0 text-[11px] text-muted-foreground leading-snug">
              Injected into every conversation thread as the system prompt.
            </p>
          </Field>
        )}
      />
    </FieldGroup>
  );
}

export function AgentLimitsPane({ form }: { form: AgentFieldsForm }) {
  return (
    <FieldGroup className="gap-3">
      <AgentBudgetFields control={form.control} idPrefix="agent" />
      <Controller
        control={form.control}
        name="selfAdministrationEnabled"
        render={({ field }) => (
          <Field orientation="horizontal" className="rounded-lg border p-3">
            <FieldContent>
              <FieldLabel htmlFor="agent-self-administration">Self-administration</FieldLabel>
              <FieldDescription>
                Allow this agent to change its own capabilities through agent_change_set. Off by
                default. Changes to another agent always need that agent's owner approval.
              </FieldDescription>
            </FieldContent>
            <Switch
              id="agent-self-administration"
              checked={field.value}
              onCheckedChange={field.onChange}
            />
          </Field>
        )}
      />
    </FieldGroup>
  );
}
