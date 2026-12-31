import type { Prompt } from '@harnesys/contracts';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { PencilIcon, PlusIcon, ScrollTextIcon, Trash2Icon, ZapIcon } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import type { Agent } from '@/entities/agent';
import { deletePrompt, promptsQuery } from '@/shared/api';
import { insertIntoComposer } from '@/shared/lib/composer-insert';
import { cn } from '@/shared/lib/utils';
import { alert } from '@/shared/services/overlay';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import { CategoryLandingList, CategoryLandingSectionLabel } from '@/shared/ui/category-landing';
import { Spinner } from '@/shared/ui/spinner';
import { toast } from '@/shared/ui/toast';
import { openPromptEditor } from './prompt-editor-dialog';

export function PromptList({ agent, threadId }: { agent: Agent; threadId: string }) {
  const queryClient = useQueryClient();
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const promptsResult = useQuery(promptsQuery(agent.orgId, agent.id));
  const prompts = promptsResult.data?.prompts ?? [];

  const addPrompt = () => {
    void openPromptEditor({ orgId: agent.orgId, initialAgentId: agent.id });
  };

  const editPrompt = (prompt: Prompt) => {
    void openPromptEditor({ orgId: agent.orgId, prompt });
  };

  const deletePromptRecord = async (prompt: Prompt) => {
    if (deletingId !== null) {
      return;
    }
    const confirmed = await alert.confirm({
      title: `Delete "${prompt.name}"?`,
      description: 'This prompt will be removed and no longer available to agents.',
      confirmText: 'Delete',
      variant: 'destructive',
    });
    if (!confirmed) {
      return;
    }
    setDeletingId(prompt.id);
    try {
      await deletePrompt(agent.orgId, prompt.id);
      await queryClient.invalidateQueries({ queryKey: ['orgs', agent.orgId, 'prompts'] });
      toast.add({ title: 'Prompt deleted', description: prompt.name });
    } catch (error) {
      toast.add({
        title: 'Could not delete prompt',
        description: error instanceof Error ? error.message : undefined,
      });
    } finally {
      setDeletingId(null);
    }
  };

  let content: ReactNode;
  if (promptsResult.isPending) {
    content = (
      <div className="flex items-center justify-center py-4">
        <Spinner className="size-4 text-muted-foreground" />
      </div>
    );
  } else if (promptsResult.error) {
    content = (
      <p className="rounded-md border border-dashed px-3 py-2.5 text-destructive text-sm leading-snug">
        {promptsResult.error.message}
      </p>
    );
  } else if (prompts.length === 0) {
    content = (
      <p className="rounded-md border border-dashed px-3 py-2.5 text-muted-foreground text-sm leading-snug">
        No prompts yet. Add one here or type /prompt in the composer.
      </p>
    );
  } else {
    content = (
      <CategoryLandingList>
        {prompts.map((prompt) => (
          <PromptListItem
            key={prompt.id}
            prompt={prompt}
            deleting={deletingId === prompt.id}
            onInsert={() =>
              insertIntoComposer(threadId, {
                type: 'text',
                text: prompt.description,
                skills: prompt.skills,
              })
            }
            onEdit={() => editPrompt(prompt)}
            onDelete={() => {
              void deletePromptRecord(prompt);
            }}
          />
        ))}
      </CategoryLandingList>
    );
  }

  return (
    <section className="min-w-0" data-testid="prompt-list">
      <div className="mb-2.5 flex h-6 items-center justify-between gap-2">
        <CategoryLandingSectionLabel icon={<ScrollTextIcon />} className="mb-0">
          Start with
        </CategoryLandingSectionLabel>
        <Button
          type="button"
          variant="ghost"
          size="xs"
          data-testid="prompt-list-add"
          onClick={addPrompt}
        >
          <PlusIcon />
          Add prompt
        </Button>
      </div>
      {content}
    </section>
  );
}

function PromptListItem({
  prompt,
  deleting,
  onInsert,
  onEdit,
  onDelete,
}: {
  prompt: Prompt;
  deleting: boolean;
  onInsert: () => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const pluginName = prompt.origin.kind === 'plugin' ? prompt.origin.pluginName : null;
  const showControls =
    prompt.origin.kind === 'custom' && (prompt.canEdit || prompt.canDelete) && !deleting;
  return (
    <li className="group relative">
      <button
        type="button"
        data-testid={`prompt-list-item-${prompt.id}`}
        onClick={onInsert}
        className={cn(
          'flex w-full items-center gap-2.5 rounded-lg border border-transparent px-2 py-2 text-left transition-colors hover:border-border/70 hover:bg-background/60 focus-visible:border-live/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-live/15',
          showControls ? 'pr-16' : '',
        )}
      >
        <span className="flex size-7 shrink-0 items-center justify-center rounded-md bg-muted/70 text-muted-foreground [&_svg]:size-3.5">
          <ScrollTextIcon />
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex min-w-0 items-center gap-1.5">
            <span className="truncate text-sm leading-4">{prompt.name}</span>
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
          <span className="block truncate font-mono text-[11px] text-muted-foreground leading-4">
            {prompt.summary}
          </span>
          {prompt.skills.length > 0 ? (
            <span className="mt-1 flex flex-wrap gap-1">
              {prompt.skills.map((skill) => (
                <Badge
                  key={skill}
                  variant="secondary"
                  className="h-4 gap-1 px-1.5 py-0 font-normal text-[10px]"
                  aria-label={`Skill ${skill}`}
                >
                  <ZapIcon className="size-2.5" />
                  {skill}
                </Badge>
              ))}
            </span>
          ) : null}
        </span>
      </button>
      {showControls ? (
        <div className="absolute top-1/2 right-1.5 flex -translate-y-1/2 items-center gap-0.5 opacity-0 transition-opacity focus-within:opacity-100 group-hover:opacity-100">
          {prompt.canEdit ? (
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              aria-label={`Edit ${prompt.name}`}
              data-testid={`prompt-list-edit-${prompt.id}`}
              onClick={onEdit}
            >
              <PencilIcon />
            </Button>
          ) : null}
          {prompt.canDelete ? (
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              aria-label={`Delete ${prompt.name}`}
              data-testid={`prompt-list-delete-${prompt.id}`}
              disabled={deleting}
              onClick={onDelete}
            >
              <Trash2Icon />
            </Button>
          ) : null}
        </div>
      ) : null}
    </li>
  );
}
