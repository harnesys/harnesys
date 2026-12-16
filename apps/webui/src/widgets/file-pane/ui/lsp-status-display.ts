import type { LspCatalogEntry, OrgLspEntry } from '@harnesys/contracts';
import type { LspBridgeStatus } from '@/features/lsp-bridge';

export const LSP_DOT: Record<LspBridgeStatus, string> = {
  live: 'bg-status-ok',
  starting: 'bg-status-warn',
  error: 'bg-red-500',
  off: 'bg-muted-foreground/50',
};

const DOT_MUTED = LSP_DOT.off;
const DOT_WARN = LSP_DOT.starting;
const DOT_OK = LSP_DOT.live;
const DOT_ERROR = LSP_DOT.error;

export const LSP_LABEL: Record<LspBridgeStatus, string> = {
  live: 'LSP',
  starting: 'LSP...',
  error: 'LSP error',
  off: 'LSP off',
};

export const LSP_HINT: Record<LspBridgeStatus, string> = {
  live: 'Connected',
  starting: 'Connecting...',
  error: 'Server start failed',
  off: 'No server for this file',
};

export const STATUS_SEGMENT = 'flex shrink-0 items-center gap-1 px-1 hover:text-foreground';

export interface LspServerDisplay {
  label: string;
  roleLabel: string;
  stateText: string;
  dotClass: string;
  title: string;
}

export function catalogEntryFor(
  server: OrgLspEntry,
  catalog: LspCatalogEntry[],
): LspCatalogEntry | undefined {
  const exact = catalog.find((entry) => entry.serverId === server.serverId);
  if (exact !== undefined) {
    return exact;
  }
  const rawId = rawServerId(server.serverId);
  if (rawId !== server.serverId) {
    const byRawId = catalog.find((entry) => entry.serverId === rawId);
    if (byRawId !== undefined) {
      return byRawId;
    }
  }
  return catalog.find((entry) => entry.command === server.command);
}

function rawServerId(serverId: string): string {
  const match = /^plugin:[^:]+:(.+)$/.exec(serverId);
  return match?.[1] ?? serverId;
}

export function lspServerDisplay(
  server: OrgLspEntry,
  status: LspBridgeStatus,
  catalog: LspCatalogEntry[],
): LspServerDisplay {
  const entry = catalogEntryFor(server, catalog);
  const label = entry?.label ?? server.serverId;
  const roleLabel = server.role === 'lint' ? 'Linter' : 'Language server';
  const prefix = `${label} (${server.serverId}) — command: ${server.command}`;
  if (server.disabled) {
    return {
      label,
      roleLabel,
      stateText: 'disabled',
      dotClass: DOT_MUTED,
      title: `${prefix}\nDisabled — re-enable it in Settings → LSP`,
    };
  }
  if (!server.granted) {
    return {
      label,
      roleLabel,
      stateText: 'needs approval',
      dotClass: DOT_WARN,
      title: `${prefix}\nPlugin server is not approved — approve the plugin, then press Restart`,
    };
  }
  if (!server.binaryOk) {
    if (entry === undefined) {
      return {
        label,
        roleLabel,
        stateText: 'command not found',
        dotClass: DOT_WARN,
        title: `${prefix}\nCommand "${server.command}" not found on this host`,
      };
    }
    return {
      label,
      roleLabel,
      stateText: entry.installable ? 'not installed' : 'install manually',
      dotClass: DOT_WARN,
      title: entry.installable
        ? `${prefix}\nNot installed — install with: ${entry.install}`
        : `${prefix}\nNot installed — install it manually: ${entry.install}`,
    };
  }
  if (status === 'live') {
    return {
      label,
      roleLabel,
      stateText: 'ready',
      dotClass: DOT_OK,
      title: `${prefix}\nReady — connected`,
    };
  }
  if (status === 'starting') {
    return {
      label,
      roleLabel,
      stateText: 'starting',
      dotClass: DOT_WARN,
      title: `${prefix}\nStarting — connecting…`,
    };
  }
  if (status === 'error') {
    return {
      label,
      roleLabel,
      stateText: 'error',
      dotClass: DOT_ERROR,
      title: `${prefix}\n${server.lastError ?? 'Server start failed'}`,
    };
  }
  return {
    label,
    roleLabel,
    stateText: 'configured',
    dotClass: DOT_MUTED,
    title: `${prefix}\nConfigured — no active session for this file yet`,
  };
}
