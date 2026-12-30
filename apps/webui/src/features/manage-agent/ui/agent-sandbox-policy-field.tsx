import type { ExecutionProfileListItem } from '@harnesys/contracts';
import { Controller, type UseFormReturn, useWatch } from 'react-hook-form';
import { Field, FieldLabel } from '@/shared/ui/field';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/shared/ui/select';
import type { AgentFieldsInput, AgentFieldsOutput } from '../model/agent-fields';
import { agentSandboxPolicyHint } from '../model/agent-sandbox-policy';

type AgentFieldsForm = UseFormReturn<AgentFieldsInput, unknown, AgentFieldsOutput>;

export function AgentSandboxPolicyField({
  form,
  effectiveProfile,
}: {
  form: AgentFieldsForm;
  effectiveProfile: ExecutionProfileListItem | undefined;
}) {
  const mode = useWatch({ control: form.control, name: 'sandboxPolicyMode' });
  return (
    <Controller
      control={form.control}
      name="sandboxPolicyMode"
      render={({ field }) => (
        <Field>
          <FieldLabel>Host protection override</FieldLabel>
          <Select value={field.value} onValueChange={field.onChange}>
            <SelectTrigger data-testid="agent-sandbox-policy">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="inherit">Inherit from profile</SelectItem>
              <SelectItem value="off">Unrestricted</SelectItem>
              <SelectItem value="os">OS sandbox</SelectItem>
            </SelectContent>
          </Select>
          <p className="text-muted-foreground text-xs leading-snug">
            {agentSandboxPolicyHint(mode ?? 'inherit', effectiveProfile)}
          </p>
        </Field>
      )}
    />
  );
}
