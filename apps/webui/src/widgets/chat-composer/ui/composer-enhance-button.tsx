import { Loader2Icon, SparklesIcon, SquareIcon, TriangleAlertIcon, XIcon } from 'lucide-react';
import { Button } from '@/shared/ui/button';

export function ComposerEnhanceButton({
  disabled,
  hasText,
  pending,
  onEnhance,
  onCancel,
}: {
  disabled: boolean;
  hasText: boolean;
  pending: boolean;
  onEnhance: () => void;
  onCancel: () => void;
}) {
  const blocked = pending ? false : disabled || !hasText;
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      className="relative size-6 text-muted-foreground hover:bg-sidebar-accent/60 hover:text-sidebar-foreground"
      disabled={blocked}
      onClick={pending ? onCancel : onEnhance}
      title={pending ? 'Cancel prompt enhancement' : 'Improve prompt'}
      aria-label={pending ? 'Cancel prompt enhancement' : 'Improve prompt'}
      data-testid="composer-enhance-prompt"
    >
      {pending ? (
        <>
          <Loader2Icon className="size-3.5 animate-spin" />
          <SquareIcon className="absolute size-1.5 fill-current" />
        </>
      ) : (
        <SparklesIcon className="size-3.5" />
      )}
    </Button>
  );
}

export function ComposerEnhanceError({
  message,
  onDismiss,
}: {
  message: string;
  onDismiss: () => void;
}) {
  return (
    <div
      className="mb-2 flex items-start gap-2 rounded-lg border border-destructive/40 bg-destructive/5 px-3 py-1.5 text-destructive text-xs"
      data-testid="composer-enhance-error"
      role="alert"
    >
      <TriangleAlertIcon className="mt-0.5 size-3.5 shrink-0" />
      <span className="min-w-0 flex-1 break-words">{message}</span>
      <Button
        type="button"
        variant="ghost"
        size="icon-xs"
        onClick={onDismiss}
        title="Dismiss error"
        aria-label="Dismiss error"
      >
        <XIcon />
      </Button>
    </div>
  );
}
