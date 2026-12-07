import type { ToolchainRuntimeVersion } from '@harnesys/contracts';
import { RotateCcwIcon, Trash2Icon, UploadIcon } from 'lucide-react';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import { StatusDot } from '@/shared/ui/status-dot';

interface RuntimeVersionListProps {
  runtimes: readonly ToolchainRuntimeVersion[];
  activeRuntimeId: string | null;
  pinnedId: string;
  pending: boolean;
  onUse: (runtimeId: string | null) => void;
  onUpdate: (runtimeId: string) => void;
  onReinstall: (runtimeId: string) => void;
  onRemove: (runtimeId: string) => void;
}

export function RuntimeVersionList({
  runtimes,
  activeRuntimeId,
  pinnedId,
  pending,
  onUse,
  onUpdate,
  onReinstall,
  onRemove,
}: RuntimeVersionListProps) {
  const pinned = runtimes.find((runtime) => runtime.id === pinnedId);
  const active = runtimes.find((runtime) => runtime.id === activeRuntimeId);

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <p className="min-w-0 flex-1 text-muted-foreground text-xs">
          {summaryOf(pinnedId, pinned, active)}
        </p>
        {pinnedId === 'auto' ? null : (
          <Button
            type="button"
            variant="ghost"
            size="xs"
            disabled={pending}
            onClick={() => onUse(null)}
            data-testid="toolchain-runtime-use-auto"
          >
            Use Auto
          </Button>
        )}
      </div>

      {runtimes.length === 0 ? null : (
        <div className="flex flex-col divide-y rounded-md border" data-testid="toolchain-runtimes">
          {runtimes.map((runtime) => (
            <RuntimeRow
              key={runtime.id}
              runtime={runtime}
              active={runtime.id === activeRuntimeId}
              pinned={runtime.id === pinnedId}
              pending={pending}
              onUse={() => onUse(runtime.id)}
              onUpdate={() => onUpdate(runtime.id)}
              onReinstall={() => onReinstall(runtime.id)}
              onRemove={() => onRemove(runtime.id)}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function summaryOf(
  pinnedId: string,
  pinned: ToolchainRuntimeVersion | undefined,
  active: ToolchainRuntimeVersion | undefined,
): string {
  if (pinnedId !== 'auto') {
    return pinned === undefined
      ? 'Pinned version is no longer installed — pick another version or use Auto.'
      : `Pinned to ${pinned.version} (${pinned.manager}).`;
  }
  if (active === undefined) {
    return 'Auto — no installed version yet.';
  }
  return `Auto — latest installed is ${active.version} (${active.manager}).`;
}

interface RuntimeRowProps {
  runtime: ToolchainRuntimeVersion;
  active: boolean;
  pinned: boolean;
  pending: boolean;
  onUse: () => void;
  onUpdate: () => void;
  onReinstall: () => void;
  onRemove: () => void;
}

function RuntimeRow({
  runtime,
  active,
  pinned,
  pending,
  onUse,
  onUpdate,
  onReinstall,
  onRemove,
}: RuntimeRowProps) {
  return (
    <div
      className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2"
      data-testid={`toolchain-runtime-${runtime.id}`}
    >
      <StatusDot tone={active ? 'ok' : 'idle'} label={active ? 'active' : 'inactive'} />
      <div className="min-w-40 flex-1">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="font-mono text-xs leading-4">{runtime.version}</span>
          <Badge variant="outline" className="font-mono text-[10px]">
            {runtime.manager}
          </Badge>
          {pinned ? (
            <Badge variant="secondary" className="text-[10px]">
              pinned
            </Badge>
          ) : null}
          {!pinned && active ? (
            <Badge variant="secondary" className="text-[10px]">
              active
            </Badge>
          ) : null}
        </div>
        <p className="truncate font-mono text-[11px] text-muted-foreground leading-4">
          {runtime.binDir}
        </p>
      </div>
      <div className="flex items-center gap-1">
        {pinned ? null : (
          <Button
            type="button"
            variant="outline"
            size="xs"
            disabled={pending}
            onClick={onUse}
            data-testid={`toolchain-runtime-use-${runtime.id}`}
          >
            Use
          </Button>
        )}
        {runtime.actions.includes('update') ? (
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label={`Update ${runtime.version}`}
            title="Update to the latest patch in this line"
            disabled={pending}
            onClick={onUpdate}
          >
            <UploadIcon />
          </Button>
        ) : null}
        {runtime.actions.includes('reinstall') ? (
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label={`Reinstall ${runtime.version}`}
            title="Reinstall or repair this version"
            disabled={pending}
            onClick={onReinstall}
          >
            <RotateCcwIcon />
          </Button>
        ) : null}
        {runtime.actions.includes('remove') ? (
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label={`Remove ${runtime.version}`}
            title={
              pinned
                ? 'Switch to another version or Auto before removing this one'
                : 'Remove this version from disk'
            }
            disabled={pending || pinned}
            onClick={onRemove}
          >
            <Trash2Icon />
          </Button>
        ) : null}
      </div>
    </div>
  );
}
