import type { UseFormReturn } from 'react-hook-form';
import { Button } from '@/shared/ui/button';
import { Field, FieldDescription, FieldLabel } from '@/shared/ui/field';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/shared/ui/select';
import { SettingsErrorBanner } from '@/shared/ui/settings-kit';
import { Switch } from '@/shared/ui/switch';
import { TabsContent } from '@/shared/ui/tabs';
import type { AddSourceFieldsInput, AddSourceFieldsOutput } from '../model/add-source-fields';
import type { FailedAttach } from '../model/use-add-source-mutation';
import { GitSourceFields } from './git-source-fields';

export type AddSourceForm = UseFormReturn<AddSourceFieldsInput, unknown, AddSourceFieldsOutput>;

export function VisibilityField({
  form,
  restrictedToOrg,
}: {
  form: AddSourceForm;
  restrictedToOrg?: string | null;
}) {
  const restricted = Boolean(restrictedToOrg);
  const value = restricted ? 'org' : form.watch('uiVisibility');
  return (
    <Field>
      <FieldLabel htmlFor="add-source-visibility">Visibility</FieldLabel>
      <Select
        items={[
          { value: 'org', label: 'Entire org' },
          { value: 'host', label: 'This host only' },
        ]}
        value={value}
        disabled={restricted}
        onValueChange={(next) => {
          if (next === 'org' || next === 'host') {
            form.setValue('uiVisibility', next);
          }
        }}
      >
        <SelectTrigger id="add-source-visibility" size="sm" className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent className="w-full" align="start">
          <SelectItem value="org">Entire org</SelectItem>
          <SelectItem value="host">This host only</SelectItem>
        </SelectContent>
      </Select>
      <FieldDescription>
        {restrictedToOrg ?? 'Host-only hides this source from other machines in the org.'}
      </FieldDescription>
    </Field>
  );
}

export function TrustGuardField({
  checked,
  onChange,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <Field>
      <div className="flex items-start justify-between gap-4">
        <div className="flex flex-col gap-1">
          <FieldLabel htmlFor="add-source-trust-guard">Add to content guard allow list</FieldLabel>
          <FieldDescription>
            Results read from this source are treated as your own data and skip screening. You can
            turn it off later on the Content guard page.
          </FieldDescription>
        </div>
        <Switch
          id="add-source-trust-guard"
          checked={checked}
          data-testid="add-source-trust-guard"
          onCheckedChange={onChange}
        />
      </div>
    </Field>
  );
}

export function GitTabContent({
  form,
  onDefaultName,
}: {
  form: AddSourceForm;
  onDefaultName: (name: string) => void;
}) {
  return (
    <TabsContent value="git">
      <GitSourceFields form={form} onDefaultName={onDefaultName} />
    </TabsContent>
  );
}

export function FailedSourcePanel({
  failure,
  sourceId,
  pending,
  onRetry,
  onDetach,
}: {
  failure: FailedAttach;
  sourceId: string | null;
  pending: boolean;
  onRetry: () => void;
  onDetach: () => void;
}) {
  return (
    <div className="flex flex-col gap-2 rounded-md border border-destructive/40 p-3">
      <SettingsErrorBanner message={`Source failed: ${failure.message}`} />
      <p className="text-muted-foreground text-xs">
        Path: <span className="font-mono">{failure.path || 'Unavailable'}</span>
      </p>
      <div className="flex gap-2">
        <Button type="button" size="sm" variant="outline" disabled={pending} onClick={onRetry}>
          Retry
        </Button>
        <Button type="button" size="sm" variant="ghost" disabled={!sourceId} onClick={onDetach}>
          Detach
        </Button>
      </div>
      {sourceId ? null : (
        <p className="text-muted-foreground text-xs">
          Detach becomes available once the failed source appears in the source list.
        </p>
      )}
    </div>
  );
}
