import { useQuery } from '@tanstack/react-query';
import { CameraIcon } from 'lucide-react';
import { useRef, useState } from 'react';
import { Controller, type UseFormReturn } from 'react-hook-form';
import { useShallow } from 'zustand/react/shallow';
import { ActorPicker, actorPickerGroups } from '@/entities/actor';
import { type Agent, AgentAvatar, initialsFromName } from '@/entities/agent';
import { useDepartmentStore } from '@/entities/department';
import { orgActorsQuery } from '@/shared/api';
import { avatarDataUrlFromFile } from '@/shared/lib/avatar-image';
import { Button } from '@/shared/ui/button';
import { ColorPicker } from '@/shared/ui/color-picker';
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
import { toast } from '@/shared/ui/toast';
import type { AgentFieldsInput, AgentFieldsOutput } from '../model/agent-fields';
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
          <Controller
            control={form.control}
            name="avatar"
            render={({ field }) => (
              <AgentAvatarField
                name={form.watch('name')}
                color={form.watch('color') ?? null}
                value={field.value ?? null}
                onChange={field.onChange}
              />
            )}
          />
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
        <Controller
          control={form.control}
          name="color"
          render={({ field }) => (
            <div className="mt-4 flex flex-col gap-2 border-border/50 border-t pt-3">
              <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                <span className="font-medium text-[11px] text-muted-foreground">
                  Initials color
                </span>
                <span className="text-[11px] text-muted-foreground/70">
                  Shown when no image is set.
                </span>
              </div>
              <ColorPicker
                size="md"
                value={field.value ?? null}
                onChange={field.onChange}
                allowDefault
                allowCustom
                testIdPrefix="agent-color"
              />
            </div>
          )}
        />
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

function AgentAvatarField({
  name,
  color,
  value,
  onChange,
}: {
  name: string;
  color: string | null;
  value: string | null;
  onChange: (value: string | null) => void;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const pick = (file: File | undefined) => {
    if (!file) {
      return;
    }
    setUploading(true);
    avatarDataUrlFromFile(file)
      .then(onChange)
      .catch((error: Error) => {
        toast.add({ title: 'Avatar upload failed', description: error.message });
      })
      .finally(() => {
        setUploading(false);
      });
  };
  const actionLabel = value ? 'Change avatar' : 'Upload avatar';
  const actionTitle = uploading ? 'Processing...' : actionLabel;
  return (
    <div className="flex shrink-0 flex-col items-center gap-2 sm:w-24">
      <span className="font-medium text-xs">Avatar</span>
      <div className="relative">
        <AgentAvatar
          initials={initialsFromName(name)}
          color={color}
          src={value}
          size="lg"
          title={name}
          className="size-16 text-lg shadow-md ring-1 ring-border/80"
        />
        <button
          type="button"
          disabled={uploading}
          aria-label={actionLabel}
          title={actionTitle}
          onClick={() => {
            fileRef.current?.click();
          }}
          data-testid="agent-avatar-upload"
          className="absolute -right-1 -bottom-1 flex size-6 items-center justify-center rounded-full border border-border bg-background text-muted-foreground shadow-sm transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
        >
          <CameraIcon className="size-3.5" />
        </button>
      </div>
      {value ? (
        <Button
          type="button"
          variant="ghost"
          size="xs"
          disabled={uploading}
          onClick={() => {
            onChange(null);
          }}
          data-testid="agent-avatar-remove"
        >
          Remove
        </Button>
      ) : (
        <span className="text-[10px] text-muted-foreground">No image</span>
      )}
      <input
        ref={fileRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        className="hidden"
        data-testid="agent-avatar-input"
        onChange={(event) => {
          pick(event.target.files?.[0]);
          event.target.value = '';
        }}
      />
    </div>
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
