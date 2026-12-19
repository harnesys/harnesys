import { EVAL_MAX_PROMPT_CHARS, EVAL_MAX_TITLE_CHARS, type EvalBench } from '@harnesys/contracts';
import { SaveIcon } from 'lucide-react';
import { useId, useState } from 'react';
import { Button } from '@/shared/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/shared/ui/dialog';
import { Input } from '@/shared/ui/input';
import { Textarea } from '@/shared/ui/textarea';

export function EvalPromptDialog({
  bench,
  onClose,
  onSave,
}: {
  bench: EvalBench;
  onClose: () => void;
  onSave: (input: { title?: string; prompt?: string }) => Promise<void>;
}) {
  const [title, setTitle] = useState(bench.title);
  const [prompt, setPrompt] = useState(bench.prompt);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const titleId = useId();
  const promptId = useId();
  const trimmedTitle = title.trim();
  const dirty = trimmedTitle !== bench.title || prompt !== bench.prompt;
  const valid = trimmedTitle.length > 0 && prompt.trim().length > 0;

  const save = async () => {
    if (!valid) {
      setError(trimmedTitle.length === 0 ? 'Title is required' : 'Prompt is required');
      return;
    }
    if (!dirty) {
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const input: { title?: string; prompt?: string } = {};
      if (trimmedTitle !== bench.title) {
        input.title = trimmedTitle;
      }
      if (prompt !== bench.prompt) {
        input.prompt = prompt;
      }
      await onSave(input);
      onClose();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not update eval');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !saving) {
          onClose();
        }
      }}
    >
      <DialogContent
        className="flex max-h-[88vh] flex-col sm:max-w-2xl"
        data-testid="eval-prompt-dialog"
      >
        <DialogHeader>
          <DialogTitle>Edit prompt</DialogTitle>
          <DialogDescription>
            Update the title and prompt for this eval before any runs start.
          </DialogDescription>
        </DialogHeader>
        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto pr-1">
          <label htmlFor={titleId} className="flex flex-col gap-1.5 text-sm">
            <span className="font-medium text-muted-foreground text-xs">Title</span>
            <Input
              id={titleId}
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              maxLength={EVAL_MAX_TITLE_CHARS}
              disabled={saving}
            />
          </label>
          <label htmlFor={promptId} className="flex flex-col gap-1.5 text-sm">
            <span className="font-medium text-muted-foreground text-xs">Prompt</span>
            <Textarea
              id={promptId}
              value={prompt}
              onChange={(event) => setPrompt(event.target.value)}
              className="max-h-72 min-h-32"
              maxLength={EVAL_MAX_PROMPT_CHARS}
              disabled={saving}
            />
          </label>
          {error ? (
            <p className="text-destructive text-sm" role="alert">
              {error}
            </p>
          ) : null}
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" size="sm" disabled={saving} onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={saving || !dirty || !valid}
            title={!dirty ? 'No changes to save' : undefined}
            onClick={() => void save()}
          >
            <SaveIcon />
            {saving ? 'Saving…' : 'Save'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
