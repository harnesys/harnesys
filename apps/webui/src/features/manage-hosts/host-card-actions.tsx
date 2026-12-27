import type { HostView } from '@harnesys/contracts';
import {
  EllipsisIcon,
  FolderOpenIcon,
  Loader2Icon,
  LogOutIcon,
  PencilIcon,
  SquareTerminalIcon,
  WrenchIcon,
} from 'lucide-react';
import { Button } from '@/shared/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/shared/ui/dropdown-menu';
import type { HostCardHandlers } from './host-card-handlers';
import { configSyncLabel, hostUpdateAvailable } from './host-status';

interface HostCardActionsProps {
  host: HostView;
  busy: boolean;
  localNodeId: string | null;
  handlers: HostCardHandlers;
}

export function HostCardActions({ host, busy, localNodeId, handlers }: HostCardActionsProps) {
  const connection = host.connection;
  const node = host.node;
  const isSelfNode = node !== undefined && localNodeId !== null && node.id === localNodeId;
  const showMenu = !(isSelfNode && node?.role === 'relay');
  const showFiles = host.capabilities.files && Boolean(connection || node);

  return (
    <div className="flex items-center justify-end gap-1 border-t px-2 py-1.5">
      {connection && host.capabilities.terminal ? (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={busy}
          onClick={() => handlers.onTerminal(host)}
          data-testid={`host-terminal-${host.id}`}
        >
          <SquareTerminalIcon className="size-3.5" />
          Terminal
        </Button>
      ) : null}
      {showFiles ? (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={busy}
          onClick={() => handlers.onFiles(host)}
          data-testid={`host-files-${host.id}`}
        >
          <FolderOpenIcon className="size-3.5" />
          Files
        </Button>
      ) : null}
      {connection ? (
        <>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={busy}
            onClick={() => handlers.onOpen(host, 'doctor')}
            data-testid={`host-setup-${host.id}`}
          >
            <WrenchIcon className="size-3.5" />
            Setup
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={busy}
            onClick={() => handlers.onEdit(host)}
            data-testid={`host-edit-${host.id}`}
          >
            <PencilIcon className="size-3.5" />
            Edit
          </Button>
        </>
      ) : null}
      {showMenu ? (
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                disabled={busy}
                data-testid={`host-menu-${host.id}`}
              />
            }
          >
            {busy ? (
              <Loader2Icon className="size-3.5 animate-spin" />
            ) : (
              <EllipsisIcon className="size-4" />
            )}
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="min-w-48">
            <HostMenuItems host={host} isSelfNode={isSelfNode} handlers={handlers} />
          </DropdownMenuContent>
        </DropdownMenu>
      ) : null}
    </div>
  );
}

interface HostMenuItemsProps {
  host: HostView;
  isSelfNode: boolean;
  handlers: HostCardHandlers;
}

function HostMenuItems({ host, isSelfNode, handlers }: HostMenuItemsProps) {
  const connection = host.connection;
  const node = host.node;
  const canManageService = Boolean(connection && node);

  return (
    <>
      {connection ? (
        <DropdownMenuItem
          onClick={() => handlers.onCheck(host)}
          data-testid={`host-check-${host.id}`}
        >
          Check connection
        </DropdownMenuItem>
      ) : null}
      {connection && !node && !host.jobId ? (
        <DropdownMenuItem onClick={() => handlers.onMakeFleetNode(host)}>
          Make fleet node
        </DropdownMenuItem>
      ) : null}
      {canManageService && hostUpdateAvailable(host) ? (
        <DropdownMenuItem onClick={() => handlers.onUpdateWorker(host)}>
          Update worker
        </DropdownMenuItem>
      ) : null}
      {canManageService ? (
        <DropdownMenuItem onClick={() => handlers.onRestartWorker(host)}>
          Restart service
        </DropdownMenuItem>
      ) : null}
      {canManageService && host.capabilities.terminal ? (
        <DropdownMenuItem onClick={() => handlers.onOpenLogs(host)}>
          Open service logs
        </DropdownMenuItem>
      ) : null}
      {canManageService ? <DropdownMenuSeparator /> : null}
      {node && !isSelfNode ? (
        <>
          <DropdownMenuGroup>
            <DropdownMenuLabel>Fleet</DropdownMenuLabel>
            <DropdownMenuItem onClick={() => handlers.onDisconnect(host)}>
              Disconnect
            </DropdownMenuItem>
            {node.status === 'draining' ? (
              <DropdownMenuItem onClick={() => handlers.onReconnect(host)}>
                Reconnect
              </DropdownMenuItem>
            ) : null}
            <DropdownMenuItem onClick={() => handlers.onRotate(host)}>
              Rotate token
            </DropdownMenuItem>
          </DropdownMenuGroup>
          <DropdownMenuSeparator />
        </>
      ) : null}
      {node && isSelfNode && node.role === 'worker' ? (
        <DropdownMenuItem variant="destructive" onClick={() => handlers.onLeave(host)}>
          <LogOutIcon />
          Leave organization
        </DropdownMenuItem>
      ) : (
        <DropdownMenuItem variant="destructive" onClick={() => handlers.onRemove(host)}>
          Remove
        </DropdownMenuItem>
      )}
      {node && !isSelfNode ? (
        <p className="px-1.5 py-1 text-muted-foreground text-xs">
          Config sync {configSyncLabel(node.sync).toLowerCase()}
        </p>
      ) : null}
    </>
  );
}
