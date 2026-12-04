import { Controller, type UseFormReturn } from 'react-hook-form';
import { useShallow } from 'zustand/react/shallow';
import type { Agent } from '@/entities/agent';
import { useDepartmentStore } from '@/entities/department';
import { ColorSwatches } from '@/shared/ui/color-swatches';
import { Field, FieldError, FieldGroup, FieldLabel } from '@/shared/ui/field';
import { Input } from '@/shared/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/shared/ui/select';
import { Textarea } from '@/shared/ui/textarea';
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
  return (
    <FieldGroup className="min-h-0 flex-1 gap-3">
      <AgentOwnershipSummary owner={owner} primaryUnitName={primaryUnit?.name ?? null} />
      <div className="grid shrink-0 grid-cols-2 gap-3">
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
      </div>
      <Controller
        control={form.control}
        name="departmentId"
        render={({ field }) => (
          <Field className="shrink-0">
            <FieldLabel>Department (primary unit)</FieldLabel>
            <Select
              value={field.value ?? ''}
              items={{
                '': 'No department',
                ...Object.fromEntries(
                  departments.map((department) => [department.id, department.name]),
                ),
              }}
              onValueChange={(next) => field.onChange(next === '' ? null : next)}
            >
              <SelectTrigger className="w-full" size="sm">
                <SelectValue placeholder="No department" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="">No department</SelectItem>
                {departments.map((department) => (
                  <SelectItem key={department.id} value={department.id}>
                    {department.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="text-[11px] text-muted-foreground leading-snug">
              Saving moves this agent&apos;s primary unit membership. Secondary memberships are
              managed in Settings → Organization → Structure.
            </p>
          </Field>
        )}
      />
      <Controller
        control={form.control}
        name="color"
        render={({ field }) => (
          <Field className="shrink-0">
            <FieldLabel>Color</FieldLabel>
            <ColorSwatches
              value={field.value ?? null}
              onChange={field.onChange}
              testIdPrefix="agent-color"
            />
          </Field>
        )}
      />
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
export function AgentLimitsPane({ form }: { form: AgentFieldsForm }) {
  return (
    <FieldGroup className="gap-3">
      <AgentBudgetFields control={form.control} idPrefix="agent" />
    </FieldGroup>
  );
}
