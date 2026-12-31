import { GitBranchIcon, Loader2Icon } from 'lucide-react';
import { revealProjectEntry } from '@/shared/api/files';
import { Button } from '@/shared/ui/button';

interface BranchTypedCheckoutProps {
  sourceId: string;
  typed: string;
  elsewhere: { id: string; path: string } | null;
  blocked: boolean;
  blockedReason: string | null;
  pending: boolean;
  onCheckout: () => void;
}

export function BranchTypedCheckout({
  sourceId,
  typed,
  elsewhere,
  blocked,
  blockedReason,
  pending,
  onCheckout,
}: BranchTypedCheckoutProps) {
  if (elsewhere) {
    return (
      <div className="flex min-w-0 flex-col gap-1 px-2 py-1.5">
        <div className="flex min-w-0 items-center gap-2 text-[13px]">
          <GitBranchIcon className="size-4 shrink-0 text-muted-foreground" />
          <span className="min-w-0 flex-1 truncate font-mono text-[13px]">{typed}</span>
        </div>
        <div className="flex min-w-0 flex-wrap items-center gap-1.5 pl-5">
          <span className="min-w-0 break-all text-[11px] text-muted-foreground">
            Open in {elsewhere.path}
          </span>
          <Button
            type="button"
            size="xs"
            variant="ghost"
            onClick={() => void revealProjectEntry(sourceId, '', elsewhere.id)}
          >
            Open
          </Button>
        </div>
      </div>
    );
  }
  return (
    <>
      <button
        type="button"
        data-git-menu-item="true"
        disabled={blocked}
        title={blockedReason ?? `Checkout '${typed}'`}
        onClick={() => {
          if (!blocked) {
            onCheckout();
          }
        }}
        className="flex min-h-7 w-full min-w-0 items-center gap-2 rounded-md px-2 py-1 text-left text-[13px] outline-none transition-colors hover:bg-muted/60 focus-visible:bg-muted/70 disabled:cursor-not-allowed disabled:opacity-50"
      >
        <GitBranchIcon className="size-4 shrink-0 text-muted-foreground" />
        <span className="min-w-0 flex-1 truncate font-mono text-[13px]">
          Checkout &apos;{typed}&apos;
        </span>
        {pending ? <Loader2Icon className="size-3 shrink-0 animate-spin" /> : null}
      </button>
      <p className="px-2 pb-1 pl-7 text-[11px] text-muted-foreground">
        Local tracking branch is created when the name exists on the remote.
      </p>
    </>
  );
}
