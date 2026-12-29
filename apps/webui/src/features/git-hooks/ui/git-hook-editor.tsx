import { GIT_HOOK_CONTENT_MAX } from '@harnesys/studio-shared';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import type { GitCheckoutScope } from '@/shared/api/git';
import { getGitHook, putGitHook } from '@/shared/api/git-hooks';
import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/shared/ui/select';
import { Switch } from '@/shared/ui/switch';
import { Textarea } from '@/shared/ui/textarea';
import { toast } from '@/shared/ui/toast';
import { HOOK_TEMPLATES, hookTemplate } from '../model/hook-templates';

const HOOK_NAME_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Unknown error';
}

export function HookEditor({
  sourceId,
  scope,
  existingName,
  existingNames,
  onCancel,
  onSaved,
}: {
  sourceId: string;
  scope?: GitCheckoutScope | undefined;
  existingName: string | null;
  existingNames: string[];
  onCancel: () => void;
  onSaved: (name: string) => void;
}) {
  const hookQuery = useQuery({
    queryKey: ['sources', sourceId, 'git', 'hook', scope?.worktreeId, existingName],
    queryFn: () => getGitHook(sourceId, existingName ?? '', scope),
    enabled: existingName !== null,
  });
  if (existingName !== null) {
    if (hookQuery.isLoading) {
      return <p className="py-6 text-center text-muted-foreground text-sm">Loading hook…</p>;
    }
    if (hookQuery.isError || !hookQuery.data) {
      const message = hookQuery.isError ? errorMessage(hookQuery.error) : 'Hook not found';
      return (
        <p className="rounded-md bg-destructive/10 px-3 py-2 text-destructive text-sm">{message}</p>
      );
    }
    return (
      <HookForm
        key={hookQuery.data.name}
        sourceId={sourceId}
        scope={scope}
        existingName={hookQuery.data.name}
        existingNames={existingNames}
        initialContent={hookQuery.data.content}
        initialEnabled={hookQuery.data.enabled}
        onCancel={onCancel}
        onSaved={onSaved}
      />
    );
  }
  return (
    <HookForm
      key="new"
      sourceId={sourceId}
      scope={scope}
      existingName={null}
      existingNames={existingNames}
      initialContent={HOOK_TEMPLATES[0]?.content ?? '#!/bin/sh\n'}
      initialEnabled
      onCancel={onCancel}
      onSaved={onSaved}
    />
  );
}

function HookForm({
  sourceId,
  scope,
  existingName,
  existingNames,
  initialContent,
  initialEnabled,
  onCancel,
  onSaved,
}: {
  sourceId: string;
  scope?: GitCheckoutScope | undefined;
  existingName: string | null;
  existingNames: string[];
  initialContent: string;
  initialEnabled: boolean;
  onCancel: () => void;
  onSaved: (name: string) => void;
}) {
  const [template, setTemplate] = useState(
    existingName === null ? (HOOK_TEMPLATES[0]?.name ?? 'custom') : 'custom',
  );
  const [name, setName] = useState(existingName ?? HOOK_TEMPLATES[0]?.name ?? '');
  const [content, setContent] = useState(initialContent);
  const [enabled, setEnabled] = useState(initialEnabled);
  const isNew = existingName === null;
  const invalidName = isNew && !HOOK_NAME_RE.test(name.trim());
  const nameTaken = isNew && existingNames.includes(name.trim());
  const nameError = invalidName || nameTaken;

  const saveMutation = useMutation({
    mutationFn: () => putGitHook(sourceId, name.trim(), { content, enabled }, scope),
    onSuccess: () => onSaved(name.trim()),
    onError: (error) => {
      toast.add({ title: 'Save hook failed', description: errorMessage(error) });
    },
  });

  const canSave = !nameError && content.trim().length > 0 && !saveMutation.isPending;
  const templateDescription =
    hookTemplate(template)?.description ??
    'Custom hook. Git runs it by file name at the matching lifecycle event.';

  return (
    <form
      className="flex flex-col gap-3 rounded-lg border border-border/60 p-3"
      data-testid="git-hook-editor"
      onSubmit={(event) => {
        event.preventDefault();
        if (canSave) {
          saveMutation.mutate();
        }
      }}
    >
      {isNew ? (
        <>
          <div className="flex flex-wrap items-end gap-2">
            <div className="flex flex-col gap-1 text-xs">
              <span className="text-muted-foreground">Template</span>
              <Select
                value={template}
                onValueChange={(next) => {
                  const value = next ?? 'custom';
                  setTemplate(value);
                  const picked = hookTemplate(value);
                  if (picked) {
                    setName(picked.name);
                    setContent(picked.content);
                  } else {
                    setName('');
                    setContent('#!/bin/sh\nset -e\n');
                  }
                }}
              >
                <SelectTrigger className="h-8 w-56" size="sm" data-testid="git-hook-template">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    {HOOK_TEMPLATES.map((item) => (
                      <SelectItem key={item.name} value={item.name}>
                        <span className="font-mono">{item.label}</span>
                      </SelectItem>
                    ))}
                    <SelectItem value="custom">Custom hook</SelectItem>
                  </SelectGroup>
                </SelectContent>
              </Select>
            </div>
            <div className="flex min-w-0 flex-1 flex-col gap-1 text-xs">
              <label className="text-muted-foreground" htmlFor="git-hook-name">
                Hook name
              </label>
              <Input
                id="git-hook-name"
                value={name}
                maxLength={64}
                placeholder="pre-commit"
                aria-invalid={nameError || undefined}
                className="h-8 font-mono text-xs"
                data-testid="git-hook-name"
                onChange={(event) => {
                  setName(event.target.value);
                  setTemplate('custom');
                }}
              />
            </div>
          </div>
          {nameError ? (
            <p className="text-destructive text-xs">
              {nameTaken
                ? 'A hook with this name already exists. Edit it from the hooks list.'
                : 'Use letters, digits, hyphens, or underscores; start with a letter or digit.'}
            </p>
          ) : (
            <p className="text-muted-foreground text-xs">{templateDescription}</p>
          )}
        </>
      ) : (
        <div className="flex items-center gap-2">
          <span className="text-muted-foreground text-xs">Hook</span>
          <span className="font-mono text-sm">{existingName}</span>
        </div>
      )}
      <div className="flex flex-col gap-1 text-xs">
        <label className="text-muted-foreground" htmlFor="git-hook-script">
          Script
        </label>
        <Textarea
          id="git-hook-script"
          value={content}
          rows={12}
          maxLength={GIT_HOOK_CONTENT_MAX}
          spellCheck={false}
          className="min-h-[200px] w-full resize-y font-mono text-xs"
          data-testid="git-hook-content"
          onChange={(event) => setContent(event.target.value)}
        />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs">
          <Switch
            size="sm"
            checked={enabled}
            aria-label="Hook executable"
            data-testid="git-hook-editor-enabled"
            onCheckedChange={(checked) => setEnabled(checked)}
          />
          <span>Enabled (executable)</span>
        </div>
        <div className="flex items-center gap-2">
          <Button type="button" size="sm" variant="ghost" onClick={onCancel}>
            Cancel
          </Button>
          <Button type="submit" size="sm" disabled={!canSave} data-testid="git-hook-save">
            {saveMutation.isPending ? 'Saving…' : 'Save hook'}
          </Button>
        </div>
      </div>
    </form>
  );
}
