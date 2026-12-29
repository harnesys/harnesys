import type { GitHookInfo, GitHooksState } from '@harnesys/studio-shared';
import { PencilIcon, PlusIcon, Trash2Icon } from 'lucide-react';
import type { ReactNode } from 'react';
import type { GitCheckoutScope } from '@/shared/api/git';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import { Switch } from '@/shared/ui/switch';
import { HookEditor } from './git-hook-editor';

export type HookEditorState = { kind: 'new' } | { kind: 'edit'; name: string } | null;

export function GitHooksList({
  sourceId,
  scope,
  state,
  editor,
  toggling,
  deleting,
  onEditorChange,
  onToggle,
  onDelete,
  onSaved,
}: {
  sourceId: string;
  scope?: GitCheckoutScope | undefined;
  state: GitHooksState;
  editor: HookEditorState;
  toggling: boolean;
  deleting: boolean;
  onEditorChange: (editor: HookEditorState) => void;
  onToggle: (hook: GitHookInfo, enabled: boolean) => void;
  onDelete: (hook: GitHookInfo) => void;
  onSaved: (name: string) => void;
}) {
  let content: ReactNode;
  if (editor !== null) {
    content = (
      <HookEditor
        sourceId={sourceId}
        scope={scope}
        existingName={editor.kind === 'edit' ? editor.name : null}
        existingNames={state.hooks.map((hook) => hook.name)}
        onCancel={() => onEditorChange(null)}
        onSaved={onSaved}
      />
    );
  } else if (state.hooks.length === 0) {
    content = (
      <div
        className="rounded-lg border border-border/60 border-dashed px-4 py-6 text-center text-muted-foreground text-sm"
        data-testid="git-hooks-empty"
      >
        No hooks in <code className="font-mono">{state.hooksDir}</code>. Create one to validate or
        react to git operations.
      </div>
    );
  } else {
    content = (
      <ul className="flex flex-col rounded-lg border border-border/60" data-testid="git-hooks-list">
        {state.hooks.map((hook) => (
          <HookRow
            key={hook.name}
            hook={hook}
            toggling={toggling}
            deleting={deleting}
            onToggle={(enabled) => onToggle(hook, enabled)}
            onEdit={() => onEditorChange({ kind: 'edit', name: hook.name })}
            onDelete={() => onDelete(hook)}
          />
        ))}
      </ul>
    );
  }

  return (
    <section className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="font-medium text-sm">Hooks</span>
          <Badge variant="secondary" className="font-mono text-[10px]">
            {state.hooks.length}
          </Badge>
        </div>
        {editor === null ? (
          <Button
            type="button"
            size="sm"
            variant="outline"
            data-testid="git-hooks-new"
            onClick={() => onEditorChange({ kind: 'new' })}
          >
            <PlusIcon className="size-3.5" />
            New hook
          </Button>
        ) : null}
      </div>
      {content}
    </section>
  );
}

function HookRow({
  hook,
  toggling,
  deleting,
  onToggle,
  onEdit,
  onDelete,
}: {
  hook: GitHookInfo;
  toggling: boolean;
  deleting: boolean;
  onToggle: (enabled: boolean) => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  return (
    <li
      className="flex items-center gap-2 border-border/60 border-b px-3 py-2 last:border-b-0"
      data-testid={`git-hook-${hook.name}`}
    >
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span className="truncate font-mono text-sm">{hook.name}</span>
          {hook.standard ? (
            <Badge variant="outline" className="text-[10px]">
              standard
            </Badge>
          ) : null}
        </div>
      </div>
      <Switch
        size="sm"
        checked={hook.enabled}
        disabled={toggling}
        aria-label={`${hook.enabled ? 'Disable' : 'Enable'} ${hook.name}`}
        data-testid={`git-hook-toggle-${hook.name}`}
        onCheckedChange={onToggle}
      />
      <Button
        type="button"
        variant="ghost"
        size="icon-xs"
        title="Edit hook"
        aria-label={`Edit ${hook.name}`}
        onClick={onEdit}
      >
        <PencilIcon className="size-3.5" />
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon-xs"
        title="Delete hook"
        aria-label={`Delete ${hook.name}`}
        disabled={deleting}
        onClick={onDelete}
      >
        <Trash2Icon className="size-3.5" />
      </Button>
    </li>
  );
}
