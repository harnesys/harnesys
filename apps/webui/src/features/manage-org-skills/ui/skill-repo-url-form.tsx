import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { Button } from '@/shared/ui/button';
import { DialogFooter } from '@/shared/ui/dialog';
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from '@/shared/ui/field';
import { Input } from '@/shared/ui/input';
import {
  emptyInstallSkillStep,
  type InstallSkillStepValues,
  installSkillStepSchema,
} from '../model/install-skill-form';

interface SkillRepoUrlFormProps {
  pending: boolean;
  onCancel: () => void;
  onScan: (values: InstallSkillStepValues) => void;
}

export function SkillRepoUrlForm({ pending, onCancel, onScan }: SkillRepoUrlFormProps) {
  const form = useForm<InstallSkillStepValues>({
    resolver: zodResolver(installSkillStepSchema),
    defaultValues: emptyInstallSkillStep(),
  });
  return (
    <form
      className="flex min-h-0 flex-col gap-4"
      onSubmit={form.handleSubmit((values) => {
        onScan(values);
      })}
    >
      <FieldGroup>
        <Field>
          <FieldLabel htmlFor="install-skill-url">Repository URL</FieldLabel>
          <Input
            id="install-skill-url"
            placeholder="https://github.com/org/repo"
            autoFocus
            {...form.register('url')}
          />
          <FieldDescription>
            Any git URL, public or reachable over SSH. The repository is cloned to a temporary
            folder and scanned for SKILL.md files.
          </FieldDescription>
          <FieldError errors={[form.formState.errors.url]} />
        </Field>
        <Field>
          <FieldLabel htmlFor="install-skill-ref">Branch or tag</FieldLabel>
          <Input id="install-skill-ref" placeholder="Default branch" {...form.register('ref')} />
          <FieldDescription>Leave empty to use the repository default.</FieldDescription>
          <FieldError errors={[form.formState.errors.ref]} />
        </Field>
      </FieldGroup>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" disabled={pending}>
          {pending ? 'Scanning…' : 'Scan repository'}
        </Button>
      </DialogFooter>
    </form>
  );
}
