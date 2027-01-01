import { BanIcon, CheckIcon } from 'lucide-react';
import type { UseFormReturn } from 'react-hook-form';
import { type GuardRuleFields, guardRulePreview } from '@/shared/lib/tool-guards';
import { Field, FieldDescription, FieldError, FieldLabel } from '@/shared/ui/field';
import { Input } from '@/shared/ui/input';
import { ToggleGroup, ToggleGroupItem } from '@/shared/ui/toggle-group';
import type { AgentFieldsInput, AgentFieldsOutput } from '../model/agent-fields';

type AgentFieldsForm = UseFormReturn<AgentFieldsInput, unknown, AgentFieldsOutput>;

export function GuardRuleRow({
  form,
  index,
  total,
  rule,
  toolNames,
  errors,
}: {
  form: AgentFieldsForm;
  index: number;
  total: number;
  rule: GuardRuleFields;
  toolNames: string[];
  errors: Partial<Record<keyof GuardRuleFields, string>>;
}) {
  const preview = guardRulePreview(rule);
  const toolError = errors.tool;
  const pathError = errors.path;
  const idError = errors.id;
  const id = `guard-rule-${index}`;
  return (
    <div className="flex min-w-0 flex-col gap-3" data-testid="agent-guard-rule-editor">
      <p className="text-[11px] text-muted-foreground leading-snug">
        Rule {index + 1} of {total}. Rules run top to bottom; the first match for a path wins.
      </p>
      <div className="grid gap-3 sm:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
        <Field data-invalid={toolError ? true : undefined}>
          <FieldLabel htmlFor={`${id}-tool`}>Tool or glob</FieldLabel>
          <Input
            id={`${id}-tool`}
            className="font-mono text-xs"
            placeholder="edit_file or edit_*"
            list="agent-guard-tool-names"
            aria-invalid={toolError ? true : undefined}
            {...form.register(`guards.${index}.tool`)}
          />
          <FieldDescription className="text-[11px] leading-snug">
            Exact tool name (for example <code className="font-mono">edit_file</code>), prefix glob
            (<code className="font-mono">edit_*</code>), or <code className="font-mono">*</code> for
            every tool
            {toolNames.length > 0
              ? `; ${toolNames.length} tools in the catalog have suggestions`
              : ''}
            .
          </FieldDescription>
          {toolError ? <FieldError>{toolError}</FieldError> : null}
        </Field>
        <Field>
          <FieldLabel>When matched</FieldLabel>
          <ToggleGroup
            variant="segment"
            size="sm"
            value={[rule.decision]}
            onValueChange={(next) => {
              const picked = next[0];
              if (picked === 'allow' || picked === 'deny') {
                form.setValue(`guards.${index}.decision`, picked, { shouldDirty: true });
              }
            }}
          >
            <ToggleGroupItem type="button" value="deny">
              <BanIcon />
              Block
            </ToggleGroupItem>
            <ToggleGroupItem type="button" value="allow">
              <CheckIcon />
              Allow
            </ToggleGroupItem>
          </ToggleGroup>
          <FieldDescription className="text-[11px] leading-snug">
            Block returns an error to the model. Allow only lifts guard denials; permissions and
            file rules still apply.
          </FieldDescription>
        </Field>
      </div>
      <Field data-invalid={pathError ? true : undefined}>
        <FieldLabel htmlFor={`${id}-path`}>Path pattern</FieldLabel>
        <Input
          id={`${id}-path`}
          className="font-mono text-xs"
          placeholder="**/*.spec.ts"
          aria-invalid={pathError ? true : undefined}
          {...form.register(`guards.${index}.path`)}
        />
        <FieldDescription className="text-[11px] leading-snug">
          Optional glob relative to the agent working directory (symlinks are resolved). Leave empty
          to match the tool anywhere.
        </FieldDescription>
        {pathError ? <FieldError>{pathError}</FieldError> : null}
      </Field>
      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,200px)]">
        <Field>
          <FieldLabel htmlFor={`${id}-reason`}>Reason</FieldLabel>
          <Input
            id={`${id}-reason`}
            placeholder="Tests are protected: edits are not allowed"
            {...form.register(`guards.${index}.reason`)}
          />
          <FieldDescription className="text-[11px] leading-snug">
            Shown to the model in the denial message.
          </FieldDescription>
        </Field>
        <Field data-invalid={idError ? true : undefined}>
          <FieldLabel htmlFor={`${id}-id`}>Rule id</FieldLabel>
          <Input
            id={`${id}-id`}
            className="font-mono text-xs"
            placeholder="protect-tests"
            aria-invalid={idError ? true : undefined}
            {...form.register(`guards.${index}.id`)}
          />
          <FieldDescription className="text-[11px] leading-snug">
            Optional stable id used in diagnostics.
          </FieldDescription>
          {idError ? <FieldError>{idError}</FieldError> : null}
        </Field>
      </div>
      {preview === '' ? (
        <p className="text-[11px] text-muted-foreground">
          Enter a tool name or glob to preview the rule result.
        </p>
      ) : (
        <p
          className="wrap-anywhere rounded-md bg-muted/50 px-2 py-1.5 font-mono text-[11px] text-muted-foreground leading-relaxed"
          data-testid="agent-guard-rule-preview"
        >
          {preview}
        </p>
      )}
    </div>
  );
}
