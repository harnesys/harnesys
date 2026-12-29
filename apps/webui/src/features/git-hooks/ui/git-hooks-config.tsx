import type { GitHooksMode, GitHooksState } from '@harnesys/studio-shared';
import { WebhookIcon } from 'lucide-react';
import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';
import { Switch } from '@/shared/ui/switch';

const MAX_PATH = 256;

export interface GitHooksConfigInput {
  mode: GitHooksMode;
  path?: string;
}

export function GitHooksConfig({
  state,
  busy,
  pathDraft,
  pathEditing,
  onToggle,
  onSetConfig,
  onPathDraftChange,
  onPathEditingChange,
}: {
  state: GitHooksState;
  busy: boolean;
  pathDraft: string | null;
  pathEditing: boolean;
  onToggle: (enabled: boolean) => void;
  onSetConfig: (input: GitHooksConfigInput) => void;
  onPathDraftChange: (value: string | null) => void;
  onPathEditingChange: (value: boolean) => void;
}) {
  const disabled = state.mode === 'disabled';
  const shownPath = pathDraft ?? state.customPath ?? state.savedCustomPath ?? '.githooks';
  const showPathEditor = !disabled && (pathEditing || state.mode === 'custom');

  return (
    <section className="flex flex-col gap-3 rounded-lg border border-border/60 p-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2 font-medium text-sm">
            <WebhookIcon className="size-4 text-muted-foreground" />
            Run git hooks
          </div>
          <p className="mt-0.5 text-muted-foreground text-xs">
            {disabled
              ? 'Hooks are disabled: git skips them for commits, pushes, and every other operation in this repository.'
              : `Hooks run from ${state.hooksDir || '.git/hooks'}.`}
          </p>
        </div>
        <Switch
          checked={!disabled}
          disabled={busy}
          aria-label="Run git hooks"
          data-testid="git-hooks-enabled"
          onCheckedChange={onToggle}
        />
      </div>

      {!disabled && !showPathEditor ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-muted-foreground text-xs">
            Hooks directory:{' '}
            <code className="font-mono text-foreground">{state.hooksDir || '.git/hooks'}</code>
          </span>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={busy}
            data-testid="git-hooks-use-shared"
            onClick={() => {
              onPathDraftChange(state.savedCustomPath ?? '.githooks');
              onPathEditingChange(true);
            }}
          >
            Use shared folder
          </Button>
        </div>
      ) : null}

      {showPathEditor ? (
        <div className="flex flex-wrap items-end gap-2">
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <label className="text-muted-foreground text-xs" htmlFor="git-hooks-path">
              Shared folder path in repository
            </label>
            <Input
              id="git-hooks-path"
              value={shownPath}
              disabled={busy}
              maxLength={MAX_PATH}
              placeholder=".githooks"
              className="h-8 font-mono text-xs"
              data-testid="git-hooks-path"
              onChange={(event) => onPathDraftChange(event.target.value)}
            />
          </div>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={busy || shownPath.trim() === (state.customPath ?? '')}
            data-testid="git-hooks-path-save"
            onClick={() => {
              const path = shownPath.trim();
              if (!path) {
                return;
              }
              onSetConfig({ mode: 'custom', path });
            }}
          >
            Use path
          </Button>
          {state.mode === 'custom' ? (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={busy}
              data-testid="git-hooks-use-default"
              onClick={() => onSetConfig({ mode: 'default' })}
            >
              Use default
            </Button>
          ) : (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={busy}
              onClick={() => {
                onPathEditingChange(false);
                onPathDraftChange(null);
              }}
            >
              Cancel
            </Button>
          )}
        </div>
      ) : null}

      <p className="text-[11px] text-muted-foreground">
        Stored as <code className="font-mono">core.hooksPath</code> in this repository&apos;s local
        git config.
      </p>
    </section>
  );
}
