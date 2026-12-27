import type { LspCatalogEntry, LspServerRole, OrgLspEntry } from '@harnesys/contracts';
import {
  CheckIcon,
  DownloadIcon,
  FileCode2Icon,
  PauseIcon,
  PlayIcon,
  PuzzleIcon,
  RotateCwIcon,
  Trash2Icon,
} from 'lucide-react';
import { Link } from 'react-router';
import { studioPath } from '@/shared/config/routes';
import { Button } from '@/shared/ui/button';
import { Row, RowChip, RowField, RowSection } from '@/shared/ui/capability-rows';
import type { StatusDotTone } from '@/shared/ui/status-dot';

export type LspServerAction = 'restart' | 'stop' | 'enable';

interface OrgLspServerRowProps {
  orgId: string;
  server: OrgLspEntry;
  catalog?: LspCatalogEntry;
  expanded: boolean;
  onToggle: (serverId: string) => void;
  busy: 'action' | 'install' | 'remove' | 'approve' | null;
  onAction: (serverId: string, action: LspServerAction) => void;
  onApprove: (input: { pluginName: string; serverId: string; rawServerId: string }) => void;
  onInstall: (serverId: string) => void;
  onRemove: (serverId: string) => void;
}

function roleLabel(role: LspServerRole): string {
  return role === 'lint' ? 'Linter' : 'Language server';
}

export function OrgLspServerRow({
  orgId,
  server,
  catalog,
  expanded,
  onToggle,
  busy,
  onAction,
  onApprove,
  onInstall,
  onRemove,
}: OrgLspServerRowProps) {
  const status = statusOf(server);
  const problem = problemOf(server, catalog);
  const needsApproval = !server.granted && server.origin !== 'file';
  const pluginName = server.origin.replace(/^plugin:/, '');
  const rawServerId = rawPluginServerId(pluginName, server.serverId);
  const isFile = server.origin === 'file';
  const needsInstall =
    isFile && !server.disabled && !server.binaryOk && catalog?.installable === true;
  return (
    <Row
      testId={`lsp-server-${server.serverId}`}
      title={catalog?.label ?? server.serverId}
      muted={server.disabled}
      icon={isFile ? <FileCode2Icon /> : <PuzzleIcon />}
      summary={catalog?.description ?? extensionList(server)}
      status={status}
      chips={
        <>
          <RowChip tone={server.role === 'lint' ? 'info' : 'accent'}>
            {roleLabel(server.role)}
          </RowChip>
          <RowChip tone={isFile ? 'accent' : 'neutral'}>
            {isFile ? (
              <>
                <FileCode2Icon className="size-2.5" />
                lsp.json
              </>
            ) : (
              `plugin: ${pluginName}`
            )}
          </RowChip>
          {needsApproval && <RowChip tone="warn">needs approval</RowChip>}
        </>
      }
      onToggle={() => onToggle(server.serverId)}
      expanded={expanded}
      actions={
        <>
          {needsApproval && (
            <Button
              type="button"
              variant="outline"
              size="xs"
              disabled={busy === 'approve'}
              onClick={() => onApprove({ pluginName, serverId: server.serverId, rawServerId })}
            >
              <CheckIcon />
              Approve
            </Button>
          )}
          {needsInstall && (
            <Button
              type="button"
              variant="outline"
              size="xs"
              disabled={busy === 'install'}
              onClick={() => onInstall(server.serverId)}
            >
              <DownloadIcon />
              Install
            </Button>
          )}
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label={`Restart ${server.serverId}`}
            title="Restart"
            onClick={() => onAction(server.serverId, 'restart')}
          >
            <RotateCwIcon />
          </Button>
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label={server.disabled ? `Enable ${server.serverId}` : `Stop ${server.serverId}`}
            title={server.disabled ? 'Enable' : 'Stop'}
            onClick={() => onAction(server.serverId, server.disabled ? 'enable' : 'stop')}
          >
            {server.disabled ? <PlayIcon /> : <PauseIcon />}
          </Button>
          {isFile && (
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label={`Delete ${server.serverId}`}
              title="Delete"
              disabled={busy === 'remove'}
              onClick={() => onRemove(server.serverId)}
            >
              <Trash2Icon />
            </Button>
          )}
        </>
      }
    >
      <RowSection label="Details">
        <RowField label="Server" value={server.serverId} />
        <RowField label="Role" value={roleLabel(server.role)} />
        <RowField
          label="Command"
          value={[server.command, ...(server.args ?? [])].filter(Boolean).join(' ')}
        />
        <RowField label="Extensions" value={extensionList(server)} />
        <RowField
          label="Source"
          value={isFile ? `orgs/${orgId}/lsp.json` : `plugin: ${pluginName}`}
        />
        {problem && (
          <div className="flex flex-col gap-0.5 rounded-md border border-border bg-muted/40 px-2 py-1.5">
            <p className="text-xs">{problem.title}</p>
            {problem.hint && <p className="text-[11px] text-muted-foreground">{problem.hint}</p>}
            {!server.binaryOk && (
              <Link
                to={studioPath.settings(orgId, 'toolchain')}
                className="text-[11px] text-underline underline-offset-2"
                data-testid={`lsp-toolchain-link-${server.serverId}`}
              >
                Open toolchain settings
              </Link>
            )}
          </div>
        )}
        {!problem && status.label === 'Off' && (
          <p className="text-muted-foreground text-xs">
            Ready — it starts on the first editor or agent request.
          </p>
        )}
      </RowSection>
    </Row>
  );
}

function statusOf(server: OrgLspEntry): { tone: StatusDotTone; label: string } {
  if (server.disabled) {
    return { tone: 'off', label: 'Disabled' };
  }
  if (!server.binaryOk) {
    return { tone: 'wait', label: 'Not installed' };
  }
  if (!server.granted) {
    return { tone: 'wait', label: 'Needs approval' };
  }
  if (server.status === 'live') {
    return { tone: 'live', label: 'Ready' };
  }
  if (server.status === 'error') {
    return { tone: 'danger', label: 'Error' };
  }
  return { tone: 'off', label: 'Off' };
}

function rawPluginServerId(pluginName: string, serverId: string): string {
  const prefix = `plugin:${pluginName}:`;
  return serverId.startsWith(prefix) ? serverId.slice(prefix.length) : serverId;
}

function extensionList(server: OrgLspEntry): string {
  const extensions = Object.keys(server.extensionToLanguage);
  return extensions.length > 0 ? extensions.join(', ') : 'no extensions';
}

function problemOf(
  server: OrgLspEntry,
  catalog: LspCatalogEntry | undefined,
): { title: string; hint?: string } | undefined {
  if (server.disabled) {
    return { title: 'Server is off', hint: 'Press the play button to enable it.' };
  }
  if (!server.granted) {
    return {
      title: 'Plugin server is not approved',
      hint: 'Press Approve to let this plugin-provided server start.',
    };
  }
  if (!server.binaryOk) {
    let hint =
      'Install it via toolchain settings or make sure the command is on PATH, then press restart.';
    if (catalog?.installable === false) {
      hint = catalog.install;
    } else if (catalog?.install !== undefined) {
      hint = `Install with: ${catalog.install}`;
    }
    return { title: `Command not found: ${server.command}`, hint };
  }
  if (server.lastError !== undefined) {
    return { title: server.lastError };
  }
  if (server.status === 'error') {
    return { title: 'Server failed to start', hint: 'Press restart to try again.' };
  }
  return undefined;
}
