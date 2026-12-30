import {
  AUTO_MODE_MODEL_KINDS,
  AUTO_MODE_PROMPT_MAX,
  DEFAULT_AUTO_MODE_PROMPT,
} from '@harnesys/contracts';
import { useQuery } from '@tanstack/react-query';
import { Controller, type UseFormReturn, useWatch } from 'react-hook-form';
import { orgSettingsQuery } from '@/shared/api/org-skills';
import { Field, FieldDescription, FieldLabel } from '@/shared/ui/field';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/shared/ui/select';
import { Textarea } from '@/shared/ui/textarea';
import type { AgentFieldsInput, AgentFieldsOutput } from '../model/agent-fields';
import { ModelSelect } from './model-select';

type AgentFieldsForm = UseFormReturn<AgentFieldsInput, unknown, AgentFieldsOutput>;

export function AgentAutoModePane({ form, orgId }: { form: AgentFieldsForm; orgId: string }) {
  const settingsQuery = useQuery(orgSettingsQuery(orgId));
  const orgAutoMode = settingsQuery.data?.autoMode;
  const mode = useWatch({ control: form.control, name: 'autoModeEnabled' }) ?? 'inherit';
  const orgPrompt = orgAutoMode?.prompt?.trim() ?? '';
  let orgStatus = '';
  if (orgAutoMode !== undefined) {
    orgStatus = orgAutoMode.enabled ? ' (enabled)' : ' (disabled)';
  }
  return (
    <div className="flex flex-col gap-4" data-testid="agent-auto-mode-pane">
      <Controller
        control={form.control}
        name="autoModeEnabled"
        render={({ field }) => (
          <Field>
            <FieldLabel>Auto mode</FieldLabel>
            <Select value={field.value} onValueChange={field.onChange}>
              <SelectTrigger data-testid="agent-auto-mode-enabled">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="inherit">{`Inherit from organization${orgStatus}`}</SelectItem>
                <SelectItem value="on">Enabled for this agent</SelectItem>
                <SelectItem value="off">Disabled for this agent</SelectItem>
              </SelectContent>
            </Select>
            <FieldDescription>
              When enabled, a classifier reviews ask permission prompts: safe calls run
              automatically, irreversible actions are denied, and uncertain ones still ask a person.
              Deny policies and hard gates are never bypassed.
            </FieldDescription>
          </Field>
        )}
      />
      {mode === 'off' ? (
        <p className="text-muted-foreground text-xs">
          Auto mode is off for this agent; permission prompts always wait for a person.
        </p>
      ) : null}
      <Controller
        control={form.control}
        name="autoModeModelId"
        render={({ field }) => (
          <Field>
            <FieldLabel>Classifier model</FieldLabel>
            <ModelSelect
              orgId={orgId}
              value={field.value || null}
              onChange={(next) => field.onChange(next ?? '')}
              kinds={AUTO_MODE_MODEL_KINDS}
              emptyLabel="Inherit from organization"
              placeholder="Select classifier model"
              triggerClassName="w-full sm:w-72"
              size="sm"
            />
            <FieldDescription>
              Decision and chat models are supported. Chat models are called with reasoning disabled
              when the model allows it. Empty inherits the organization model.
            </FieldDescription>
          </Field>
        )}
      />
      <Controller
        control={form.control}
        name="autoModePrompt"
        render={({ field }) => (
          <Field>
            <FieldLabel>Policy prompt</FieldLabel>
            <Textarea
              value={field.value}
              onChange={field.onChange}
              onBlur={field.onBlur}
              name={field.name}
              ref={field.ref}
              maxLength={AUTO_MODE_PROMPT_MAX}
              rows={6}
              placeholder={orgPrompt !== '' ? orgPrompt : DEFAULT_AUTO_MODE_PROMPT}
              className="min-h-[120px] w-full resize-y font-mono text-xs"
            />
            <FieldDescription>
              {orgPrompt !== ''
                ? 'Empty inherits the organization policy prompt.'
                : 'Empty inherits the built-in policy prompt from the organization.'}{' '}
              The verdict contract stays fixed.
            </FieldDescription>
          </Field>
        )}
      />
    </div>
  );
}
