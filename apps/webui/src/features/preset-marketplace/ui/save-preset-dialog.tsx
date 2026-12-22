import type {
  AgentPresetBody,
  BoardPresetBody,
  PresetDetail,
  PresetKind,
  SavePresetBody,
} from '@harnesys/contracts';
import { PRESET_SLUG_PATTERN } from '@harnesys/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { savePreset } from '@/shared/api';
import { type DialogComponentProps, dialog } from '@/shared/services/overlay';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import { DialogFooter } from '@/shared/ui/dialog';
import { Field, FieldError, FieldGroup, FieldLabel } from '@/shared/ui/field';
import { Input } from '@/shared/ui/input';
import { Textarea } from '@/shared/ui/textarea';
import { toast } from '@/shared/ui/toast';
import {
  localPresetId,
  presetBundledSkillNames,
  presetMcpNames,
  presetSlug,
  presetSubagentCount,
} from '../model/preset-mappers';

export interface SavePresetDialogData {
  orgId: string;
  kind: PresetKind;
  body: AgentPresetBody | BoardPresetBody;
  name: string;
  description?: string;
  tags?: string[];
  detail?: PresetDetail;
}

export function openSavePresetDialog(data: SavePresetDialogData): Promise<PresetDetail | null> {
  return dialog.open(SavePresetDialog, {
    title: data.detail ? 'Edit preset' : 'Save as preset',
    description: data.detail
      ? 'Update this preset and bump its version.'
      : 'Save the whole agent — its configuration, subagents and custom dependencies — as a reusable preset.',
    className: 'sm:max-w-xl',
    testId: 'save-preset-dialog',
    data,
  });
}

function SavePresetDialog({
  onResolve,
  data,
}: DialogComponentProps<PresetDetail | null, SavePresetDialogData>) {
  const queryClient = useQueryClient();
  const kind = data?.kind ?? 'agent';
  const body = data?.body;
  const agentBody = kind === 'agent' ? (body as AgentPresetBody | undefined) : undefined;
  const [name, setName] = useState(data?.name ?? '');
  const [slug, setSlug] = useState(
    data?.detail
      ? (data.detail.id.split('/')[1] ?? presetSlug(data.name))
      : presetSlug(data?.name ?? ''),
  );
  const [slugTouched, setSlugTouched] = useState(Boolean(data?.detail));
  const [description, setDescription] = useState(data?.description ?? '');
  const [tags, setTags] = useState((data?.tags ?? []).join(', '));
  const [instructions, setInstructions] = useState(agentBody?.agent.instructions ?? '');
  const [saving, setSaving] = useState(false);

  if (!data || !body) {
    return null;
  }

  const trimmedName = name.trim();
  const trimmedSlug = slug.trim();
  const slugValid = PRESET_SLUG_PATTERN.test(trimmedSlug);
  const canSave = trimmedName.length > 0 && slugValid && !saving;

  const submit = async () => {
    if (!canSave) {
      return;
    }
    setSaving(true);
    try {
      const id = data.detail?.id ?? localPresetId(trimmedSlug);
      const tagList = tags
        .split(',')
        .map((tag) => tag.trim())
        .filter(Boolean);
      const meta = {
        id,
        name: trimmedName,
        ...(description.trim() ? { description: description.trim() } : {}),
        ...(tagList.length > 0 ? { tags: tagList } : {}),
      };
      let payload: SavePresetBody;
      if (kind === 'agent' && agentBody) {
        payload = {
          kind: 'agent',
          ...meta,
          body: {
            ...agentBody,
            agent: {
              ...agentBody.agent,
              name: trimmedName,
              instructions,
            },
          },
        };
      } else {
        payload = { kind: 'board', ...meta, body: body as BoardPresetBody };
      }
      const saved = await savePreset(payload);
      await queryClient.invalidateQueries({ queryKey: ['presets'] });
      toast.add({ title: 'Preset saved', description: `${trimmedName} · v${saved.version}` });
      onResolve?.(saved);
    } catch (error) {
      toast.add({ title: error instanceof Error ? error.message : 'Could not save preset' });
    } finally {
      setSaving(false);
    }
  };

  const subagentCount = agentBody ? presetSubagentCount(agentBody) : 0;
  const bundledSkills = agentBody ? presetBundledSkillNames(agentBody) : [];
  const packagedMcp = agentBody ? presetMcpNames(agentBody) : [];

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4">
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto pr-1">
        <FieldGroup>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field>
              <FieldLabel htmlFor="preset-name">Name</FieldLabel>
              <Input
                id="preset-name"
                value={name}
                onChange={(event) => {
                  const next = event.target.value;
                  setName(next);
                  if (!slugTouched) {
                    setSlug(presetSlug(next));
                  }
                }}
                autoFocus
              />
            </Field>
            <Field data-invalid={!slugValid || undefined}>
              <FieldLabel htmlFor="preset-slug">
                ID <span className="text-muted-foreground/60">(local/…)</span>
              </FieldLabel>
              <Input
                id="preset-slug"
                value={slug}
                onChange={(event) => {
                  setSlugTouched(true);
                  setSlug(event.target.value);
                }}
                disabled={Boolean(data.detail)}
                className="font-mono"
                aria-invalid={!slugValid || undefined}
              />
              {!slugValid ? (
                <FieldError>Use lowercase letters, digits and dashes.</FieldError>
              ) : null}
            </Field>
          </div>
          <Field>
            <FieldLabel htmlFor="preset-description">Description</FieldLabel>
            <Input
              id="preset-description"
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              placeholder="What this preset is for"
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="preset-tags">
              Tags <span className="text-muted-foreground/60">(comma separated)</span>
            </FieldLabel>
            <Input
              id="preset-tags"
              value={tags}
              onChange={(event) => setTags(event.target.value)}
              placeholder="planning, research"
            />
          </Field>
        </FieldGroup>
        {agentBody ? (
          <>
            <div className="flex flex-wrap gap-1.5">
              <Badge variant="outline" className="font-mono text-[10px]">
                {agentBody.agent.role}
              </Badge>
              {subagentCount > 0 ? (
                <Badge variant="outline" className="font-mono text-[10px]">
                  {subagentCount} subagent{subagentCount === 1 ? '' : 's'}
                </Badge>
              ) : null}
              {bundledSkills.length > 0 ? (
                <Badge variant="outline" className="font-mono text-[10px]">
                  {bundledSkills.length} packaged skill{bundledSkills.length === 1 ? '' : 's'}
                </Badge>
              ) : null}
              {packagedMcp.length > 0 ? (
                <Badge variant="outline" className="font-mono text-[10px]">
                  {packagedMcp.length} MCP definition{packagedMcp.length === 1 ? '' : 's'}
                </Badge>
              ) : null}
            </div>
            <Field>
              <FieldLabel htmlFor="preset-instructions">Instructions</FieldLabel>
              <Textarea
                id="preset-instructions"
                value={instructions}
                onChange={(event) => setInstructions(event.target.value)}
                rows={8}
                className="font-mono text-xs"
              />
            </Field>
            <p className="text-muted-foreground text-xs leading-relaxed">
              Captures the complete agent tree, configuration and hooks. Custom skills and MCP
              definitions travel in the preset archive; built-in system skills stay referenced by
              name and are not copied.
            </p>
          </>
        ) : null}
        {data.detail ? (
          <p className="text-muted-foreground text-xs">
            Current version v{data.detail.version}. Saving bumps it automatically.
          </p>
        ) : null}
      </div>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={() => onResolve?.(null)}>
          Cancel
        </Button>
        <Button
          type="button"
          disabled={!canSave}
          data-testid="save-preset-submit"
          onClick={() => {
            void submit();
          }}
        >
          {saveActionLabel(saving, Boolean(data.detail))}
        </Button>
      </DialogFooter>
    </div>
  );
}

function saveActionLabel(saving: boolean, editing: boolean): string {
  if (saving) {
    return 'Saving…';
  }
  return editing ? 'Save changes' : 'Save preset';
}
