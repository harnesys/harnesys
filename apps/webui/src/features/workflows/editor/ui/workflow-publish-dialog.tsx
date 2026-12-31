import type { WorkflowDefinition, WorkflowVersion } from '@harnesys/contracts';
import { useState } from 'react';
import type { DialogComponentProps } from '@/shared/services/overlay';
import { dialog } from '@/shared/services/overlay';
import { Button } from '@/shared/ui/button';
import { DialogFooter } from '@/shared/ui/dialog';
import { Field, FieldDescription, FieldLabel } from '@/shared/ui/field';
import { Textarea } from '@/shared/ui/textarea';
import { nextWorkflowPublishVersion } from './workflow-detail-helpers';

export interface WorkflowPublishData {
  definition: WorkflowDefinition;
  versions: readonly WorkflowVersion[];
}

export function openWorkflowPublishDialog(data: WorkflowPublishData): Promise<string | null> {
  return dialog.open(WorkflowPublishDialog, {
    title: 'Publish workflow version',
    description:
      'Published versions are immutable. Draft edits stay separate until the next publish.',
    className: 'sm:max-w-md',
    testId: 'workflow-publish-dialog',
    data,
  });
}

function WorkflowPublishDialog({
  data,
  onResolve,
}: DialogComponentProps<string | null, WorkflowPublishData>) {
  const [note, setNote] = useState('');
  const nextVersion = data ? nextWorkflowPublishVersion(data.definition, data.versions) : 1;
  return (
    <div className="flex flex-col gap-4">
      <Field>
        <FieldLabel htmlFor="workflow-publish-note">Change note</FieldLabel>
        <Textarea
          id="workflow-publish-note"
          rows={3}
          value={note}
          placeholder={`What changed in v${nextVersion}?`}
          onChange={(event) => setNote(event.target.value)}
          data-testid="workflow-publish-note"
        />
        <FieldDescription>
          Publishing {data?.definition.name ?? 'this workflow'} creates immutable v{nextVersion}.
        </FieldDescription>
      </Field>
      <DialogFooter>
        <Button variant="ghost" onClick={() => onResolve?.(null)}>
          Cancel
        </Button>
        <Button onClick={() => onResolve?.(note.trim())} data-testid="workflow-publish-confirm">
          Publish v{nextVersion}
        </Button>
      </DialogFooter>
    </div>
  );
}
