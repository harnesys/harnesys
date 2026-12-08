import { useRef, useState } from 'react';
import { Controller, type UseFormReturn } from 'react-hook-form';
import { useShallow } from 'zustand/react/shallow';
import { ActorPicker, actorPickerGroups } from '@/entities/actor';
import { type Agent, AgentAvatar, initialsFromName } from '@/entities/agent';
import { useDepartmentStore } from '@/entities/department';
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
import { AgentOwnershipSummary } from './agent-ownership-summary';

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
  const primaryUnit =
    departments.find((department) => department.id === agent?.departmentId) ?? null;
  const owner = agent?.owner ?? null;
  const unitOptions = departments.map((department) => ({
    id: department.id,
    name: department.name,
    departmentKind: department.kind,
    leadName: department.lead?.displayName ?? null,
  }));
  return (
    <FieldGroup className="min-h-0 flex-1 gap-3">
      <AgentOwnershipSummary owner={owner} primaryUnitName={primaryUnit?.name ?? null} />
      <div className="grid shrink-0 grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.5fr)] gap-3">
        <Controller
          control={form.control}
          name="name"
          render={({ field, fieldState }) => (
            <Field data-invalid={fieldState.invalid || undefined}>
              <FieldLabel htmlFor="agent-name">Name</FieldLabel>
              <Input
                id="agent-name"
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
        <Controller
          control={form.control}
          name="departmentId"
          render={({ field }) => (
            <Field className="shrink-0">
              <FieldLabel>Department (primary unit)</FieldLabel>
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
            </Field>
          )}
        />
      </div>
      <p className="shrink-0 text-[11px] text-muted-foreground leading-snug">
        Saving moves this agent&apos;s primary unit membership. Secondary memberships are managed in
        Settings → Organization → Structure.
      </p>
      <div className="grid shrink-0 grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] gap-3">
        <Controller
          control={form.control}
          name="avatar"
          render={({ field }) => (
            <Field>
              <FieldLabel>Avatar</FieldLabel>
              <AgentAvatarField
                name={form.watch('name')}
                color={form.watch('color') ?? null}
                value={field.value ?? null}
                onChange={field.onChange}
              />
              <p className="text-[11px] text-muted-foreground leading-snug">
                Square images work best. Used instead of the color initials.
              </p>
            </Field>
          )}
        />
        <Controller
          control={form.control}
          name="color"
          render={({ field }) => (
            <Field>
              <FieldLabel>Color</FieldLabel>
              <ColorPicker
                size="lg"
                value={field.value ?? null}
                onChange={field.onChange}
                allowDefault
                allowCustom
                testIdPrefix="agent-color"
              />
            </Field>
          )}
        />
      </div>
      <Controller
        control={form.control}
        name="instructions"
        render={({ field }) => (
          <Field className="min-h-0 flex-1">
            <FieldLabel htmlFor="agent-instructions" className="shrink-0">
              Instructions
            </FieldLabel>
            <div className="min-h-0 flex-1">
              <Textarea
                id="agent-instructions"
                placeholder="System prompt for this agent"
                className="field-sizing-fixed h-full min-h-0 resize-none overflow-y-auto text-xs leading-relaxed"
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
  return (
    <div className="flex flex-wrap items-center gap-2">
      <AgentAvatar
        initials={initialsFromName(name)}
        color={color}
        src={value}
        size="lg"
        title={name}
      />
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={uploading}
        onClick={() => {
          fileRef.current?.click();
        }}
        data-testid="agent-avatar-upload"
      >
        {uploading ? 'Processing...' : 'Upload'}
      </Button>
      {value ? (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={uploading}
          onClick={() => {
            onChange(null);
          }}
          data-testid="agent-avatar-remove"
        >
          Remove
        </Button>
      ) : null}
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
                Allow this agent to request capability changes through agent_change_set. Off by
                default. Reverting applied changes stays available either way.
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
