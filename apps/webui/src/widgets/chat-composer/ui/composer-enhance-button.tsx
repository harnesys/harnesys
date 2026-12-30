import { Loader2Icon, SparklesIcon } from 'lucide-react';
import { Button } from '@/shared/ui/button';

export function ComposerEnhanceButton({
  disabled,
  hasText,
  pending,
  onClick,
}: {
  disabled: boolean;
  hasText: boolean;
  pending: boolean;
  onClick: () => void;
}) {
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      className="size-6 text-muted-foreground hover:bg-sidebar-accent/60 hover:text-sidebar-foreground"
      disabled={disabled || !hasText || pending}
      onClick={onClick}
      title="Improve prompt"
      aria-label="Improve prompt"
      data-testid="composer-enhance-prompt"
    >
      {pending ? (
        <Loader2Icon className="size-3.5 animate-spin" />
      ) : (
        <SparklesIcon className="size-3.5" />
      )}
    </Button>
  );
}
