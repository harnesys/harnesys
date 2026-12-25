import type { Feed, FeedRule, FeedTemplate, FeedVisibility } from '@harnesys/contracts';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useOrgId } from '@/shared/config/location';
import { alert, type DialogComponentProps, dialog } from '@/shared/services/overlay';
import { Button } from '@/shared/ui/button';
import { ColorPicker } from '@/shared/ui/color-picker';
import { DialogFooter } from '@/shared/ui/dialog';
import { Field, FieldGroup, FieldLabel } from '@/shared/ui/field';
import { IconPicker } from '@/shared/ui/icon-picker';
import { Input } from '@/shared/ui/input';
import { Textarea } from '@/shared/ui/textarea';
import { toast } from '@/shared/ui/toast';
import { feedCatalogQuery, useCreateFeed, useDeleteFeed, useUpdateFeed } from '../feeds-queries';
import { feedErrorMessage } from '../model/feed-errors';
import { DEFAULT_FEED_ICON, FEED_ICON_SUGGESTIONS, resolveFeedIcon } from '../model/feed-icons';
import { describeFeedRule, normalizeFeedRule, ruleFromTemplate } from '../model/feed-rules-helpers';
import { FeedRulesEditor } from './feed-rules-editor';
import { FeedTemplatePicker } from './feed-template-picker';
import { FeedVisibilityField } from './feed-visibility-field';

export type FeedSettingsResult =
  | { action: 'created'; feedId: string }
  | { action: 'saved' }
  | { action: 'removed' };

export interface FeedSettingsData {
  mode: 'create' | 'edit';
  feed?: Feed;
}

export function openFeedCreateDialog() {
  return dialog.open(FeedSettingsDialog, {
    title: 'New feed',
    description: 'Follow the activity you care about. Pick a template or configure rules yourself.',
    data: { mode: 'create' },
    className: 'sm:max-w-2xl',
  });
}

export function openFeedSettingsDialog(feed: Feed) {
  return dialog.open(FeedSettingsDialog, {
    title: 'Feed settings',
    description: 'Update how this feed looks and which events it collects.',
    data: { mode: 'edit', feed },
    className: 'sm:max-w-2xl',
  });
}

function showError(title: string, error: unknown): void {
  toast.add({
    title,
    description: feedErrorMessage(error, 'Request failed'),
    type: 'error',
  });
}

export function FeedSettingsDialog({
  onResolve,
  data,
}: DialogComponentProps<FeedSettingsResult, FeedSettingsData>) {
  const orgId = useOrgId() ?? '';
  const editingFeed = data?.mode === 'edit' ? data.feed : undefined;
  const creating = editingFeed === undefined;
  const readOnly = editingFeed ? !editingFeed.canEdit : false;
  const catalog = useQuery(feedCatalogQuery(orgId));
  const create = useCreateFeed(orgId);
  const update = useUpdateFeed(orgId, editingFeed?.id ?? '');
  const remove = useDeleteFeed(orgId);

  const [name, setName] = useState(editingFeed?.name ?? '');
  const [description, setDescription] = useState(editingFeed?.description ?? '');
  const [icon, setIcon] = useState(editingFeed?.icon ?? DEFAULT_FEED_ICON);
  const [color, setColor] = useState<string | null>(editingFeed?.color ?? null);
  const [visibility, setVisibility] = useState<FeedVisibility>(
    editingFeed?.visibility ?? 'personal',
  );
  const [rules, setRules] = useState<FeedRule>(() => normalizeFeedRule(editingFeed?.rules));
  const [selectedTemplateId, setSelectedTemplateId] = useState<string | null>(null);

  const saving = create.isPending || update.isPending || remove.isPending;
  const canSave = name.trim().length > 0 && !saving && !readOnly;
  const templates = catalog.data?.templates ?? [];
  const events = catalog.data?.events ?? [];
  const PreviewIcon = resolveFeedIcon(icon);

  const applyTemplate = (template: FeedTemplate): void => {
    if (readOnly) {
      return;
    }
    setSelectedTemplateId(template.id);
    setName(template.title);
    setDescription(template.description);
    setIcon(template.icon);
    setRules(ruleFromTemplate(template));
  };

  const save = (): void => {
    if (!canSave) {
      return;
    }
    const normalizedRules = normalizeFeedRule(rules);
    const trimmedName = name.trim();
    const trimmedDescription = description.trim();
    if (creating) {
      create.mutate(
        {
          name: trimmedName,
          description: trimmedDescription,
          icon,
          color,
          visibility,
          rules: normalizedRules,
        },
        {
          onSuccess: (feed) => onResolve?.({ action: 'created', feedId: feed.id }),
          onError: (error) => showError('Could not create feed', error),
        },
      );
      return;
    }
    update.mutate(
      {
        name: trimmedName,
        description: trimmedDescription,
        icon,
        color,
        rules: normalizedRules,
      },
      {
        onSuccess: () => onResolve?.({ action: 'saved' }),
        onError: (error) => showError('Could not save feed', error),
      },
    );
  };

  const deleteFeed = async (): Promise<void> => {
    if (!editingFeed?.canDelete || saving) {
      return;
    }
    const confirmed = await alert.confirm({
      title: 'Delete feed?',
      description:
        'The feed and its timeline are removed. Published entries stay in the org stream. This cannot be undone.',
      confirmText: 'Delete feed',
      variant: 'destructive',
      testId: 'feed-settings-delete-confirm',
    });
    if (!confirmed) {
      return;
    }
    remove.mutate(editingFeed.id, {
      onSuccess: () => onResolve?.({ action: 'removed' }),
      onError: (error) => showError('Could not delete feed', error),
    });
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4">
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto pr-1">
        {readOnly ? (
          <div className="rounded-lg border border-border bg-muted/30 px-3 py-2 text-muted-foreground text-xs">
            You can view this shared feed's settings, but only its owner or an org admin can edit or
            delete it.
          </div>
        ) : null}

        {creating ? (
          <FeedTemplatePicker
            templates={templates}
            events={events}
            selectedTemplateId={selectedTemplateId}
            onPick={applyTemplate}
          />
        ) : null}

        <FieldGroup>
          <Field>
            <FieldLabel htmlFor="feed-name">Name</FieldLabel>
            <Input
              id="feed-name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              disabled={readOnly}
              aria-required="true"
              placeholder={creating ? 'e.g. My issues and failed runs' : undefined}
              data-testid="feed-settings-name"
              autoFocus
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="feed-description">Description</FieldLabel>
            <Textarea
              id="feed-description"
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              disabled={readOnly}
              rows={2}
              placeholder="What belongs in this feed?"
              className="min-h-14 text-sm"
              data-testid="feed-settings-description"
            />
          </Field>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field>
              <FieldLabel>Icon</FieldLabel>
              <div
                className={
                  readOnly ? 'pointer-events-none flex items-center gap-2 opacity-70' : undefined
                }
              >
                <IconPicker
                  value={icon}
                  onChange={(next) => setIcon(next ?? DEFAULT_FEED_ICON)}
                  suggestions={FEED_ICON_SUGGESTIONS}
                  color={color}
                  testIdPrefix="feed-settings-icon"
                />
              </div>
            </Field>
            <Field>
              <FieldLabel>Color</FieldLabel>
              <div className={readOnly ? 'pointer-events-none opacity-70' : undefined}>
                <ColorPicker
                  size="md"
                  value={color}
                  onChange={setColor}
                  allowDefault
                  allowCustom
                  testIdPrefix="feed-settings-color"
                />
              </div>
            </Field>
          </div>
          <Field>
            <FieldLabel>Visibility</FieldLabel>
            <FeedVisibilityField
              creating={creating}
              value={visibility}
              current={editingFeed?.visibility}
              onChange={setVisibility}
            />
          </Field>
        </FieldGroup>

        <section className="space-y-2">
          <div className="flex items-center gap-2">
            <span className="flex size-6 items-center justify-center rounded-md bg-muted text-foreground">
              <PreviewIcon className="size-3.5" aria-hidden />
            </span>
            <div>
              <div className="font-medium text-sm">Rules</div>
              <div className="text-[11px] text-muted-foreground">
                {describeFeedRule(rules, events)}
              </div>
            </div>
          </div>
          <div className={readOnly ? 'pointer-events-none opacity-60' : undefined}>
            <FeedRulesEditor rule={rules} onChange={setRules} catalog={catalog.data} />
          </div>
          {catalog.isError ? (
            <p className="text-[11px] text-muted-foreground">
              The event catalog could not be loaded; existing selected values are preserved.
            </p>
          ) : null}
        </section>
      </div>
      <DialogFooter>
        {!creating && editingFeed?.canDelete ? (
          <Button
            type="button"
            variant="ghost"
            className="mr-auto text-destructive hover:text-destructive"
            data-testid="feed-settings-delete"
            disabled={saving}
            onClick={() => {
              void deleteFeed();
            }}
          >
            Delete feed
          </Button>
        ) : null}
        <Button type="button" variant="outline" onClick={() => onResolve?.()} disabled={saving}>
          Cancel
        </Button>
        <Button type="button" disabled={!canSave} onClick={save} data-testid="feed-settings-save">
          {creating ? 'Create feed' : 'Save feed'}
        </Button>
      </DialogFooter>
    </div>
  );
}
