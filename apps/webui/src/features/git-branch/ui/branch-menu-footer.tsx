import { Checkbox } from '@/shared/ui/checkbox';
import type { BranchMenuBlockState } from '../model/use-branch-menu';

export function BranchMenuFooter({
  blockState,
  reservationTitle,
  onReleaseChange,
}: {
  blockState: BranchMenuBlockState;
  reservationTitle: string | null;
  onReleaseChange: (value: boolean) => void;
}) {
  return (
    <>
      {blockState.needsRelease ? (
        <div className="shrink-0 border-border/60 border-t px-2 py-1.5 text-[12px]">
          <label className="flex items-center gap-2" htmlFor="git-branch-switch-release">
            <Checkbox
              id="git-branch-switch-release"
              checked={blockState.releaseConfirmed}
              onCheckedChange={(value) => onReleaseChange(value === true)}
            />
            <span className="min-w-0">
              Release reservation for {reservationTitle ?? 'issue'} and switch
            </span>
          </label>
        </div>
      ) : null}
      {blockState.dirtyBlocked ? (
        <p className="shrink-0 border-border/60 border-t px-2 py-1.5 text-[12px] text-status-warn">
          Uncommitted tracked changes must be committed or discarded before switching.
        </p>
      ) : null}
      {blockState.activeRunBlocked ? (
        <p className="shrink-0 border-border/60 border-t px-2 py-1.5 text-[12px] text-status-warn">
          An active run uses this checkout. Stop it before switching.
        </p>
      ) : null}
      <p className="shrink-0 border-border/60 border-t px-2 py-1.5 text-[11px] text-muted-foreground">
        Files in this checkout may change under running shells. Terminal working directories do not
        move.
      </p>
    </>
  );
}
