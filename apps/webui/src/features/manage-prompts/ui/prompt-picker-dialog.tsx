import type { Prompt } from '@harnesys/contracts';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { PencilIcon, PlusIcon, ScrollTextIcon, SearchIcon, Trash2Icon } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { deletePrompt, promptsQuery } from '@/shared/api';
import { cn } from '@/shared/lib/utils';
import type { DialogComponentProps } from '@/shared/services/overlay';
import { dialog } from '@/shared/services/overlay';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';
import { Spinner } from '@/shared/ui/spinner';
import { toast } from '@/shared/ui/toast';

export type PromptPickerResult =
  | { kind: 'insert'; prompt: Prompt }
  | { kind: 'create'; name?: string }
  | { kind: 'edit'; prompt: Prompt };

export interface PromptPickerData {
  orgId: string;
  agentId?: string;
}

export function openPromptPickerDialog(data: PromptPickerData): Promise<PromptPickerResult | null> {
  return dialog.open(PromptPickerDialog, {
    title: 'Insert a prompt',
    description: 'Pick a prompt to insert at the cursor.',
    className: 'sm:max-w-lg',
    testId: 'prompt-picker-dialog',
    data,
  });
}

function PromptPickerDialog({
  data,
  onResolve,
}: DialogComponentProps<PromptPickerResult | null, PromptPickerData>) {
  const orgId = data?.orgId ?? '';
  const agentId = data?.agentId;
  const queryClient = useQueryClient();
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const promptsResult = useQuery(promptsQuery(orgId, agentId));
  const prompts = promptsResult.data?.prompts ?? [];
  const items = prompts.filter((prompt) => promptMatches(prompt, query));
  const safeActive = active < items.length ? active : 0;
  useEffect(() => {
    listRef.current
      ?.querySelector(`[data-index="${safeActive}"]`)
      ?.scrollIntoView({ block: 'nearest' });
  }, [safeActive]);
  const handleSearchKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) {
      return;
    }
    if (event.key === 'ArrowDown' && items.length > 0) {
      event.preventDefault();
      setActive((index) => (index + 1) % items.length);
      return;
    }
    if (event.key === 'ArrowUp' && items.length > 0) {
      event.preventDefault();
      setActive((index) => (index - 1 + items.length) % items.length);
      return;
    }
    if (event.key === 'Enter') {
      const picked = items[safeActive] ?? items[0];
      if (picked) {
        event.preventDefault();
        onResolve?.({ kind: 'insert', prompt: picked });
      }
    }
  };

  const remove = async (prompt: Prompt) => {
    if (!orgId || deletingId !== null) {
      return;
    }
    setDeletingId(prompt.id);
    try {
      await deletePrompt(orgId, prompt.id);
      await queryClient.invalidateQueries({ queryKey: ['orgs', orgId, 'prompts'] });
      toast.add({ title: 'Prompt deleted', description: prompt.name });
      setConfirmingId(null);
    } catch (error) {
      toast.add({
        title: 'Could not delete prompt',
        description: error instanceof Error ? error.message : undefined,
      });
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="flex max-h-[60vh] min-h-0 flex-col gap-2" data-testid="prompt-picker">
      <div className="flex items-center gap-2">
        <div className="relative min-w-0 flex-1">
          <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={query}
            placeholder="Search prompts"
            className="h-8 pl-8"
            autoFocus
            data-testid="prompt-picker-search"
            onChange={(event) => {
              setQuery(event.target.value);
              setActive(0);
            }}
            onKeyDown={handleSearchKeyDown}
          />
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          data-testid="prompt-picker-new"
          onClick={() => {
            const name = query.trim();
            onResolve?.({ kind: 'create', ...(name ? { name } : {}) });
          }}
        >
          <PlusIcon />
          New prompt
        </Button>
      </div>
      <PickerBody
        listRef={listRef}
        loading={promptsResult.isPending}
        error={promptsResult.error}
        items={items}
        activeIndex={safeActive}
        hasQuery={query.trim().length > 0}
        confirmingId={confirmingId}
        deletingId={deletingId}
        onActive={setActive}
        onPick={(prompt) => onResolve?.({ kind: 'insert', prompt })}
        onEdit={(prompt) => onResolve?.({ kind: 'edit', prompt })}
        onAskDelete={(prompt) => setConfirmingId(prompt.id)}
        onCancelDelete={() => setConfirmingId(null)}
        onConfirmDelete={(prompt) => {
          void remove(prompt);
        }}
      />
    </div>
  );
}

function PickerBody({
  listRef,
  loading,
  error,
  items,
  activeIndex,
  hasQuery,
  confirmingId,
  deletingId,
  onActive,
  onPick,
  onEdit,
  onAskDelete,
  onCancelDelete,
  onConfirmDelete,
}: {
  listRef: React.RefObject<HTMLDivElement | null>;
  loading: boolean;
  error: Error | null;
  items: readonly Prompt[];
  activeIndex: number;
  hasQuery: boolean;
  confirmingId: string | null;
  deletingId: string | null;
  onActive: (index: number) => void;
  onPick: (prompt: Prompt) => void;
  onEdit: (prompt: Prompt) => void;
  onAskDelete: (prompt: Prompt) => void;
  onCancelDelete: () => void;
  onConfirmDelete: (prompt: Prompt) => void;
}) {
  if (loading) {
    return (
      <div className="flex items-center justify-center py-6">
        <Spinner className="size-4 text-muted-foreground" />
      </div>
    );
  }
  if (error !== null) {
    return <p className="text-destructive text-xs">{error.message}</p>;
  }
  if (items.length === 0) {
    return (
      <p className="py-6 text-center text-muted-foreground text-xs">
        {hasQuery ? 'No prompts match the search.' : 'No prompts yet.'}
      </p>
    );
  }
  return (
    <div ref={listRef} className="flex min-h-0 flex-col gap-1 overflow-y-auto">
      {items.map((prompt, index) => (
        <PromptPickerRow
          key={prompt.id}
          index={index}
          prompt={prompt}
          active={index === activeIndex}
          confirming={confirmingId === prompt.id}
          deleting={deletingId === prompt.id}
          onActive={() => onActive(index)}
          onPick={onPick}
          onEdit={onEdit}
          onAskDelete={onAskDelete}
          onCancelDelete={onCancelDelete}
          onConfirmDelete={onConfirmDelete}
        />
      ))}
    </div>
  );
}

function PromptPickerRow({
  index,
  prompt,
  active,
  confirming,
  deleting,
  onActive,
  onPick,
  onEdit,
  onAskDelete,
  onCancelDelete,
  onConfirmDelete,
}: {
  index: number;
  prompt: Prompt;
  active: boolean;
  confirming: boolean;
  deleting: boolean;
  onActive: () => void;
  onPick: (prompt: Prompt) => void;
  onEdit: (prompt: Prompt) => void;
  onAskDelete: (prompt: Prompt) => void;
  onCancelDelete: () => void;
  onConfirmDelete: (prompt: Prompt) => void;
}) {
  const pluginName = prompt.origin.kind === 'plugin' ? prompt.origin.pluginName : null;
  const custom = prompt.origin.kind === 'custom';
  const showControls = custom && (prompt.canEdit || prompt.canDelete) && !confirming && !deleting;
  return (
    <div
      className={cn(
        'group flex items-center gap-1 rounded-md border border-border transition-colors hover:bg-accent',
        active && 'border-live/30 bg-accent text-accent-foreground',
        showControls ? 'pr-1' : 'pr-2.5',
      )}
    >
      <button
        type="button"
        className="flex min-w-0 flex-1 items-center gap-2.5 rounded-md px-2.5 py-2 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
        data-testid={`prompt-picker-item-${prompt.id}`}
        data-index={index}
        data-active={active}
        tabIndex={-1}
        onMouseEnter={onActive}
        onClick={() => onPick(prompt)}
      >
        <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-muted/70 text-muted-foreground">
          <ScrollTextIcon className="size-3.5" aria-hidden="true" />
        </span>
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="flex min-w-0 items-center gap-1.5">
            <span className="truncate font-medium text-sm">{prompt.name}</span>
            {pluginName ? (
              <Badge
                variant="outline"
                className="h-4 max-w-28 shrink-0 px-1 font-mono text-[9px]"
                title={`Plugin: ${pluginName}`}
              >
                <span className="truncate">{pluginName}</span>
              </Badge>
            ) : null}
          </span>
          <span className="truncate text-[11px] text-muted-foreground">{prompt.summary}</span>
        </span>
      </button>
      {confirming ? (
        <div className="flex shrink-0 items-center gap-1">
          <Button
            type="button"
            size="xs"
            variant="destructive"
            disabled={deleting}
            data-testid={`prompt-picker-delete-confirm-${prompt.id}`}
            onClick={() => onConfirmDelete(prompt)}
          >
            <Trash2Icon />
            {deleting ? 'Deleting…' : 'Delete'}
          </Button>
          <Button
            type="button"
            size="xs"
            variant="ghost"
            disabled={deleting}
            onClick={onCancelDelete}
          >
            Cancel
          </Button>
        </div>
      ) : null}
      {showControls ? (
        <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity focus-within:opacity-100 group-hover:opacity-100">
          {prompt.canEdit ? (
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              aria-label={`Edit ${prompt.name}`}
              data-testid={`prompt-picker-edit-${prompt.id}`}
              onClick={() => onEdit(prompt)}
            >
              <PencilIcon />
            </Button>
          ) : null}
          {prompt.canDelete ? (
            <Button
              type="button"
              variant="destructive"
              size="icon-xs"
              aria-label={`Delete ${prompt.name}`}
              data-testid={`prompt-picker-delete-${prompt.id}`}
              onClick={() => onAskDelete(prompt)}
            >
              <Trash2Icon />
            </Button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function promptMatches(prompt: Prompt, query: string): boolean {
  const normalized = query.trim().toLowerCase();
  if (normalized.length === 0) {
    return true;
  }
  const pluginName = prompt.origin.kind === 'plugin' ? prompt.origin.pluginName : '';
  return [prompt.name, prompt.summary, pluginName].some((value) =>
    value.toLowerCase().includes(normalized),
  );
}
