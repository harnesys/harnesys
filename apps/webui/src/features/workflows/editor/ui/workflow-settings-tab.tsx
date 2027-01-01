import type { WorkflowDefinition, WorkflowSpec, WorkflowVersion } from '@harnesys/contracts';
import { DownloadIcon, LayoutTemplateIcon, SendIcon } from 'lucide-react';
import { Button } from '@/shared/ui/button';
import { Field, FieldLabel } from '@/shared/ui/field';
import { Input } from '@/shared/ui/input';
import { Textarea } from '@/shared/ui/textarea';
import { updateWorkflowMeta, updateWorkflowSchema } from '../model/workflow-spec-patch';
import type { WorkflowSaveAction } from './workflow-detail-helpers';
import { SchemaInspectorField } from './workflow-inspector-data-fields';
import { ListTextInspectorField } from './workflow-inspector-fields';
import { WorkflowVersionDiff } from './workflow-version-diff';

export interface WorkflowSettingsTabProps {
  definition: WorkflowDefinition;
  spec: WorkflowSpec;
  versions: readonly WorkflowVersion[];
  archived: boolean;
  saveAction: WorkflowSaveAction;
  publishPending: boolean;
  onChange: (spec: WorkflowSpec) => void;
  onPublish: () => void;
  onExport: () => void;
  onSaveTemplate: () => void;
}

function publishHint(archived: boolean, saveAction: WorkflowSaveAction): string | null {
  if (archived) {
    return 'Restore this workflow before publishing a new version.';
  }
  if (saveAction === 'save') {
    return 'Save the draft before publishing.';
  }
  if (saveAction === 'saved') {
    return 'The saved content is already published.';
  }
  return null;
}

export function WorkflowSettingsTab({
  definition,
  spec,
  versions,
  archived,
  saveAction,
  publishPending,
  onChange,
  onPublish,
  onExport,
  onSaveTemplate,
}: WorkflowSettingsTabProps) {
  const orderedVersions = [...versions].sort(
    (left, right) => right.versionNumber - left.versionNumber,
  );
  const hint = publishHint(archived, saveAction);
  const canPublish = !archived && saveAction === 'publish' && !publishPending;
  return (
    <div
      className="flex min-h-0 flex-1 flex-col overflow-y-auto p-4"
      data-testid="workflow-settings-tab"
    >
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-5">
        {archived ? (
          <p
            className="w-full rounded-md border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-700 dark:text-amber-300"
            data-testid="workflow-archived-notice"
          >
            This workflow is archived and read-only. Restore it before editing or publishing.
          </p>
        ) : null}
        <div className="flex w-full flex-wrap items-start justify-between gap-3">
          <h3 className="font-medium text-sm leading-8">General</h3>
          <div className="flex flex-col items-end gap-1">
            <div
              className="flex flex-wrap justify-end gap-2"
              data-testid="workflow-settings-actions"
            >
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={!canPublish}
                onClick={onPublish}
              >
                <SendIcon /> {publishPending ? 'Publishing…' : 'Publish version'}
              </Button>
              <Button type="button" variant="outline" size="sm" onClick={onExport}>
                <DownloadIcon /> Export JSON
              </Button>
              <Button type="button" variant="outline" size="sm" onClick={onSaveTemplate}>
                <LayoutTemplateIcon /> Save as template
              </Button>
            </div>
            {hint === null ? null : (
              <p
                className="text-[10px] text-muted-foreground"
                data-testid="workflow-settings-publish-hint"
              >
                {hint}
              </p>
            )}
          </div>
        </div>
        <fieldset disabled={archived} className="contents border-0 p-0">
          <section className="flex w-full flex-col gap-3">
            <Field>
              <FieldLabel htmlFor="wf-settings-name">Name</FieldLabel>
              <Input
                id="wf-settings-name"
                value={spec.meta.name}
                onChange={(event) =>
                  onChange(updateWorkflowMeta(spec, { name: event.target.value }))
                }
                data-testid="wf-settings-name"
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="wf-settings-description">Description</FieldLabel>
              <Textarea
                id="wf-settings-description"
                rows={3}
                value={spec.meta.description ?? ''}
                onChange={(event) =>
                  onChange(
                    updateWorkflowMeta(spec, {
                      description: event.target.value.length === 0 ? undefined : event.target.value,
                    }),
                  )
                }
                data-testid="wf-settings-description"
              />
            </Field>
            <ListTextInspectorField
              id="wf-settings-tags"
              label="Tags"
              value={spec.meta.tags}
              placeholder="audit, security"
              onChange={(value) => onChange(updateWorkflowMeta(spec, { tags: value }))}
            />
            <p className="text-[10px] text-muted-foreground">
              Slug: <span className="font-mono">{definition.slug}</span> · Status:{' '}
              {definition.status}
            </p>
          </section>
          <section className="flex w-full flex-col gap-3">
            <h3 className="font-medium text-sm">Arguments and outputs</h3>
            <SchemaInspectorField
              id="wf-settings-inputs"
              label="Input schema"
              value={spec.inputs}
              description="JSON Schema draft 2020-12 used to build the run argument form."
              onChange={(value) => onChange(updateWorkflowSchema(spec, 'inputs', value ?? true))}
            />
            <SchemaInspectorField
              id="wf-settings-outputs"
              label="Output schema"
              value={spec.outputs}
              description="Validated against the workflow result."
              onChange={(value) => onChange(updateWorkflowSchema(spec, 'outputs', value ?? true))}
            />
          </section>
        </fieldset>
        <p className="text-[10px] text-muted-foreground">
          Triggers (schedule, webhook, platform events) are configured in Automations with this
          workflow as the target. Export never includes secrets.
        </p>
        <section className="flex w-full flex-col gap-2">
          <h3 className="font-medium text-sm">Versions</h3>
          {orderedVersions.length === 0 ? (
            <p className="text-muted-foreground text-xs">No versions saved yet.</p>
          ) : (
            <div className="flex flex-col gap-1">
              {orderedVersions.map((version) => (
                <div
                  key={version.id}
                  className="flex items-center gap-3 rounded-md border px-2.5 py-1.5 text-xs"
                  data-testid={`workflow-version-${version.versionNumber}`}
                >
                  <span className="font-medium font-mono">v{version.versionNumber}</span>
                  <span
                    className={
                      version.status === 'published'
                        ? 'rounded bg-status-ok/15 px-1.5 py-0.5 text-[10px] text-status-ok'
                        : 'rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground'
                    }
                  >
                    {version.status}
                  </span>
                  <span className="min-w-0 flex-1 truncate font-mono text-[10px] text-muted-foreground">
                    {version.contentHash.slice(0, 12)}
                  </span>
                  {version.changeNote ? (
                    <span className="max-w-56 truncate text-[10px] text-muted-foreground">
                      {version.changeNote}
                    </span>
                  ) : null}
                </div>
              ))}
            </div>
          )}
          <WorkflowVersionDiff versions={versions} />
        </section>
      </div>
    </div>
  );
}
