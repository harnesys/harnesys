import {
  type CreateWorkflowTemplateBody,
  type WorkflowDefinition,
  WorkflowExportDocumentSchema,
  type WorkflowSpec,
  type WorkflowTemplate,
} from '@harnesys/contracts';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { parseJsonText } from '@/features/workflows/common';
import {
  createWorkflow,
  createWorkflowTemplate,
  importWorkflow,
  listWorkflowTemplates,
  workflowTemplatesQueryKey,
} from '@/shared/api/workflows';
import type { DialogComponentProps } from '@/shared/services/overlay';
import { dialog } from '@/shared/services/overlay';
import { Button } from '@/shared/ui/button';
import { Checkbox } from '@/shared/ui/checkbox';
import { DialogFooter } from '@/shared/ui/dialog';
import { ErrorNotice } from '@/shared/ui/error-notice';
import { Field, FieldDescription, FieldLabel } from '@/shared/ui/field';
import { Input } from '@/shared/ui/input';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/shared/ui/select';
import { Textarea } from '@/shared/ui/textarea';
import { defaultWorkflowSpec } from '../../editor/model/workflow-catalog';
import {
  applyWorkflowDefinitionMutation,
  applyWorkflowTemplateMutation,
} from '../model/workflow-watch';

const NEW_DIALOG_CLASS = 'sm:max-w-lg';

export function openWorkflowCreateDialog(orgId: string): Promise<WorkflowDefinition | null> {
  return dialog.open(WorkflowCreateDialog, {
    title: 'New workflow',
    description: 'Start from a blank graph or an existing template.',
    className: NEW_DIALOG_CLASS,
    testId: 'workflow-create-dialog',
    data: { orgId },
  });
}

export function openWorkflowImportDialog(orgId: string): Promise<WorkflowDefinition | null> {
  return dialog.open(WorkflowImportDialog, {
    title: 'Import workflow',
    description: 'Paste an exported workflow document or choose a JSON file.',
    className: NEW_DIALOG_CLASS,
    testId: 'workflow-import-dialog',
    data: { orgId },
  });
}

export function openWorkflowTemplateDialog(
  orgId: string,
  spec: WorkflowSpec,
  defaultName: string,
  hasUnsavedChanges = false,
): Promise<WorkflowTemplate | null> {
  return dialog.open(WorkflowTemplateDialog, {
    title: 'Save as template',
    description: 'The current graph and schemas become a reusable org template.',
    className: 'sm:max-w-md',
    testId: 'workflow-template-dialog',
    data: { orgId, spec, defaultName, hasUnsavedChanges },
  });
}

function WorkflowCreateDialog({
  data,
  onResolve,
}: DialogComponentProps<WorkflowDefinition | null, { orgId: string }>) {
  const orgId = data?.orgId ?? '';
  const queryClient = useQueryClient();
  const templatesQuery = useQuery({
    queryKey: [...workflowTemplatesQueryKey(orgId), 'list'],
    queryFn: () => listWorkflowTemplates(orgId),
    enabled: Boolean(orgId),
  });
  const templates = templatesQuery.data ?? [];
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [templateId, setTemplateId] = useState<string>('blank');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const selected = templates.find((template) => template.id === templateId);
  const spec = selected?.spec ?? defaultWorkflowSpec(name.trim() || 'Untitled workflow');
  const canSubmit = name.trim().length > 0 && !saving;
  const submit = async () => {
    if (!canSubmit) {
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const definition = await createWorkflow(orgId, {
        name: name.trim(),
        ...(description.trim().length > 0 ? { description: description.trim() } : {}),
        spec,
      });
      applyWorkflowDefinitionMutation(queryClient, orgId, definition, { action: 'created' });
      onResolve?.(definition);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not create workflow');
    } finally {
      setSaving(false);
    }
  };
  return (
    <div className="flex flex-col gap-4">
      <Field>
        <FieldLabel htmlFor="workflow-create-name">Name</FieldLabel>
        <Input
          id="workflow-create-name"
          autoFocus
          value={name}
          placeholder="Audit files"
          onChange={(event) => setName(event.target.value)}
          data-testid="workflow-create-name"
        />
      </Field>
      <Field>
        <FieldLabel htmlFor="workflow-create-description">Description</FieldLabel>
        <Textarea
          id="workflow-create-description"
          rows={2}
          value={description}
          placeholder="What this workflow does"
          onChange={(event) => setDescription(event.target.value)}
          data-testid="workflow-create-description"
        />
      </Field>
      <Field>
        <FieldLabel htmlFor="workflow-create-template">Starting point</FieldLabel>
        <Select
          items={[
            { value: 'blank', label: 'Blank graph' },
            ...templates.map((template) => ({ value: template.id, label: template.name })),
          ]}
          value={templateId}
          onValueChange={(next) => {
            if (typeof next === 'string') {
              setTemplateId(next);
              const template = templates.find((entry) => entry.id === next);
              if (template && name.trim().length === 0) {
                setName(template.name);
              }
            }
          }}
        >
          <SelectTrigger
            id="workflow-create-template"
            className="w-full"
            data-testid="workflow-create-template"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectGroup>
              <SelectItem value="blank">Blank graph</SelectItem>
              {templates.map((template) => (
                <SelectItem key={template.id} value={template.id}>
                  {template.name} · {template.source}
                </SelectItem>
              ))}
            </SelectGroup>
          </SelectContent>
        </Select>
        {selected?.description ? <FieldDescription>{selected.description}</FieldDescription> : null}
      </Field>
      {error === null ? null : <ErrorNotice title="Create failed" message={error} />}
      <DialogFooter>
        <Button variant="ghost" onClick={() => onResolve?.(null)}>
          Cancel
        </Button>
        <Button
          disabled={!canSubmit}
          onClick={() => void submit()}
          data-testid="workflow-create-submit"
        >
          {saving ? 'Creating…' : 'Create workflow'}
        </Button>
      </DialogFooter>
    </div>
  );
}

function WorkflowImportDialog({
  data,
  onResolve,
}: DialogComponentProps<WorkflowDefinition | null, { orgId: string }>) {
  const orgId = data?.orgId ?? '';
  const queryClient = useQueryClient();
  const [text, setText] = useState('');
  const [overwrite, setOverwrite] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async () => {
    const parsed = parseJsonText(text);
    if (!parsed.ok) {
      setError(`Invalid JSON: ${parsed.error}`);
      return;
    }
    const documentResult = WorkflowExportDocumentSchema.safeParse(parsed.value);
    if (!documentResult.success) {
      const issue = documentResult.error.issues[0];
      const path = issue && issue.path.length > 0 ? issue.path.join('.') : '(root)';
      setError(issue ? `${path}: ${issue.message}` : 'Invalid export document');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const definition = await importWorkflow(orgId, {
        document: documentResult.data,
        ...(overwrite ? { overwrite: true } : {}),
      });
      applyWorkflowDefinitionMutation(queryClient, orgId, definition, { action: 'imported' });
      onResolve?.(definition);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not import workflow');
    } finally {
      setSaving(false);
    }
  };
  return (
    <div className="flex flex-col gap-4">
      <Field>
        <FieldLabel htmlFor="workflow-import-file">File</FieldLabel>
        <Input
          id="workflow-import-file"
          type="file"
          accept="application/json,.json"
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (!file) {
              return;
            }
            void file.text().then(setText);
          }}
          data-testid="workflow-import-file"
        />
      </Field>
      <Field>
        <FieldLabel htmlFor="workflow-import-json">Export document JSON</FieldLabel>
        <Textarea
          id="workflow-import-json"
          rows={8}
          className="font-mono text-xs"
          value={text}
          placeholder='{ "format": "harnesys.workflow", "version": 1, ... }'
          onChange={(event) => setText(event.target.value)}
          data-testid="workflow-import-json"
        />
      </Field>
      <label className="flex items-start gap-2 text-xs" htmlFor="workflow-import-overwrite">
        <Checkbox
          id="workflow-import-overwrite"
          checked={overwrite}
          onCheckedChange={(checked) => setOverwrite(checked === true)}
          data-testid="workflow-import-overwrite"
        />
        <span>Overwrite an existing workflow with the same slug</span>
      </label>
      {error === null ? null : <ErrorNotice title="Import failed" message={error} />}
      <DialogFooter>
        <Button variant="ghost" onClick={() => onResolve?.(null)}>
          Cancel
        </Button>
        <Button
          disabled={text.trim().length === 0 || saving}
          onClick={() => void submit()}
          data-testid="workflow-import-submit"
        >
          {saving ? 'Importing…' : 'Import workflow'}
        </Button>
      </DialogFooter>
    </div>
  );
}

function WorkflowTemplateDialog({
  data,
  onResolve,
}: DialogComponentProps<
  WorkflowTemplate | null,
  { orgId: string; spec: WorkflowSpec; defaultName: string; hasUnsavedChanges?: boolean }
>) {
  const orgId = data?.orgId ?? '';
  const queryClient = useQueryClient();
  const [name, setName] = useState(data?.defaultName ?? '');
  const [description, setDescription] = useState('');
  const [tags, setTags] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const canSubmit = name.trim().length > 0 && !saving;
  const submit = async () => {
    if (!canSubmit || !data) {
      return;
    }
    setSaving(true);
    setError(null);
    const tagList = tags
      .split(',')
      .map((tag) => tag.trim())
      .filter((tag) => tag.length > 0);
    const body: CreateWorkflowTemplateBody = {
      name: name.trim(),
      spec: data.spec,
      ...(description.trim().length > 0 ? { description: description.trim() } : {}),
      ...(tagList.length > 0 ? { tags: tagList } : {}),
    };
    try {
      const template = await createWorkflowTemplate(orgId, body);
      applyWorkflowTemplateMutation(queryClient, orgId, template);
      onResolve?.(template);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not save template');
    } finally {
      setSaving(false);
    }
  };
  return (
    <div className="flex flex-col gap-4">
      {data?.hasUnsavedChanges ? (
        <p
          className="rounded-md border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-700 dark:text-amber-300"
          data-testid="workflow-template-unsaved-warning"
        >
          This template includes unsaved draft edits.
        </p>
      ) : null}
      <Field>
        <FieldLabel htmlFor="workflow-template-name">Name</FieldLabel>
        <Input
          id="workflow-template-name"
          autoFocus
          value={name}
          onChange={(event) => setName(event.target.value)}
          data-testid="workflow-template-name"
        />
      </Field>
      <Field>
        <FieldLabel htmlFor="workflow-template-description">Description</FieldLabel>
        <Textarea
          id="workflow-template-description"
          rows={2}
          value={description}
          onChange={(event) => setDescription(event.target.value)}
        />
      </Field>
      <Field>
        <FieldLabel htmlFor="workflow-template-tags">Tags</FieldLabel>
        <Input
          id="workflow-template-tags"
          value={tags}
          placeholder="audit, security"
          onChange={(event) => setTags(event.target.value)}
        />
      </Field>
      {error === null ? null : <ErrorNotice title="Template failed" message={error} />}
      <DialogFooter>
        <Button variant="ghost" onClick={() => onResolve?.(null)}>
          Cancel
        </Button>
        <Button
          disabled={!canSubmit}
          onClick={() => void submit()}
          data-testid="workflow-template-submit"
        >
          {saving ? 'Saving…' : 'Save template'}
        </Button>
      </DialogFooter>
    </div>
  );
}
