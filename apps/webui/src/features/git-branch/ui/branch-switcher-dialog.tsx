import type { DialogComponentProps } from '@/shared/services/overlay';
import { Button } from '@/shared/ui/button';
import { DialogFooter } from '@/shared/ui/dialog';
import { BranchSwitcherContent } from './branch-switcher-content';

export interface BranchSwitcherDialogData {
  sourceId: string;
  worktreeId?: string;
  currentBranch?: string | null;
  initialBranch?: string;
  sourceName?: string;
  onCommit?: () => void;
  onHistory?: () => void;
}

export function BranchSwitcherDialog({
  onResolve,
  data,
}: DialogComponentProps<string, BranchSwitcherDialogData>) {
  return (
    <div className="flex flex-col gap-2">
      <BranchSwitcherContent
        sourceId={data?.sourceId ?? ''}
        worktreeId={data?.worktreeId}
        currentBranch={data?.currentBranch}
        initialBranch={data?.initialBranch}
        {...(data?.sourceName ? { sourceName: data.sourceName } : {})}
        {...(data?.onCommit ? { onCommit: data.onCommit } : {})}
        {...(data?.onHistory ? { onHistory: data.onHistory } : {})}
        onDone={(branch) => onResolve?.(branch)}
      />
      <DialogFooter>
        <Button type="button" variant="outline" onClick={() => onResolve?.()}>
          Cancel
        </Button>
      </DialogFooter>
    </div>
  );
}
