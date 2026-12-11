import { Controller, type UseFormReturn } from 'react-hook-form';
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from '@/shared/ui/field';
import { Input } from '@/shared/ui/input';
import {
  type AddSourceFieldsInput,
  type AddSourceFieldsOutput,
  defaultNameFromUrl,
} from '../model/add-source-fields';

interface GitSourceFieldsProps {
  form: UseFormReturn<AddSourceFieldsInput, unknown, AddSourceFieldsOutput>;
  onDefaultName: (next: string) => void;
}

export function GitSourceFields({ form, onDefaultName }: GitSourceFieldsProps) {
  return (
    <FieldGroup>
      <Controller
        control={form.control}
        name="url"
        render={({ field, fieldState }) => (
          <Field data-invalid={fieldState.invalid || undefined}>
            <FieldLabel htmlFor="add-source-git-url">Repository URL</FieldLabel>
            <Input
              {...field}
              id="add-source-git-url"
              placeholder="https://github.com/org/repo.git"
              aria-invalid={fieldState.invalid || undefined}
              onChange={(event) => {
                field.onChange(event);
                onDefaultName(defaultNameFromUrl(event.target.value));
              }}
            />
            <FieldDescription>Public HTTPS URL (no token in config).</FieldDescription>
            {fieldState.error ? <FieldError>{fieldState.error.message}</FieldError> : null}
          </Field>
        )}
      />
      <Controller
        control={form.control}
        name="branch"
        render={({ field }) => (
          <Field>
            <FieldLabel htmlFor="add-source-git-branch">Branch</FieldLabel>
            <Input {...field} id="add-source-git-branch" placeholder="Default branch if empty" />
            <FieldDescription>Leave empty to use the remote default branch.</FieldDescription>
          </Field>
        )}
      />
      <Controller
        control={form.control}
        name="credRef"
        render={({ field }) => (
          <Field>
            <FieldLabel htmlFor="add-source-git-cred">Credential reference</FieldLabel>
            <Input
              {...field}
              id="add-source-git-cred"
              placeholder="Optional credential reference"
            />
            <FieldDescription>
              Reference to a stored credential for private repositories.
            </FieldDescription>
          </Field>
        )}
      />
    </FieldGroup>
  );
}
