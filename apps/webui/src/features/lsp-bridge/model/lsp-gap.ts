import type {
  LspCatalogEntry,
  LspServerRole,
  OrgLspEntry,
  OrgLspListResponse,
} from '@harnesys/contracts';
import { extensionOfPath, findServersForPath, matchesPathExtensions } from './lsp-path';

export interface LspInstallCandidate {
  serverId: string;
  label: string;
  role: LspServerRole;
  install: string;
  installable: boolean;
  command: string;
  args?: string[];
  extensionToLanguage: Record<string, string>;
  configured: boolean;
  binaryOk: boolean;
}

export interface LspGap {
  usable: boolean;
  intelligence: boolean;
  message: string;
  candidate?: LspInstallCandidate;
}

export function mergeSourceLspList(
  orgList: OrgLspListResponse,
  sourceList: OrgLspListResponse,
): OrgLspListResponse {
  const sourceFileServers = sourceList.servers.filter((server) => server.origin === 'file');
  if (sourceFileServers.length === 0) {
    return orgList;
  }
  const sourceIds = new Set(sourceFileServers.map((server) => server.serverId));
  return {
    ...orgList,
    servers: [
      ...sourceFileServers,
      ...orgList.servers.filter(
        (server) => !(server.origin === 'file' && sourceIds.has(server.serverId)),
      ),
    ],
    diagnostics: [...orgList.diagnostics, ...sourceList.diagnostics],
  };
}

export function resolveLspGap(list: OrgLspListResponse, path: string): LspGap {
  const catalog = list.catalog ?? [];
  const matches = findServersForPath(list.servers, path);
  const usableServers = matches.filter(
    (server) => !server.disabled && server.granted && server.binaryOk,
  );
  if (usableServers.length > 0) {
    return {
      usable: true,
      intelligence: usableServers.some(
        (server) => (server.role ?? 'intelligence') === 'intelligence',
      ),
      message: '',
    };
  }
  const active = mostActionable(matches);
  if (active !== undefined) {
    return gapForServer(active, catalog);
  }
  const candidate = catalogCandidate(catalog, path);
  if (candidate === undefined) {
    return { usable: false, intelligence: false, message: noServerMessage(path) };
  }
  return {
    usable: false,
    intelligence: false,
    message: candidateMessage(candidate),
    candidate,
  };
}

function mostActionable(matches: OrgLspEntry[]): OrgLspEntry | undefined {
  let best: OrgLspEntry | undefined;
  let bestRank = -1;
  for (const server of matches) {
    const rank = actionability(server);
    if (rank > bestRank) {
      best = server;
      bestRank = rank;
    }
  }
  return best;
}

function actionability(server: OrgLspEntry): number {
  if (!server.disabled && !server.granted) {
    return 3;
  }
  if (!server.disabled) {
    return 2;
  }
  return server.granted ? 0 : 1;
}

function gapForServer(server: OrgLspEntry, catalog: LspCatalogEntry[]): LspGap {
  if (server.disabled) {
    return {
      usable: false,
      intelligence: false,
      message: `LSP server "${server.serverId}" is disabled — re-enable it in Settings → LSP`,
    };
  }
  if (!server.granted) {
    return {
      usable: false,
      intelligence: false,
      message: `LSP server "${server.serverId}" is not granted — approve the plugin, then press Restart`,
    };
  }
  if (server.binaryOk) {
    return {
      usable: true,
      intelligence: (server.role ?? 'intelligence') === 'intelligence',
      message: '',
    };
  }
  if (server.origin === 'file') {
    const entry =
      catalog.find((item) => item.serverId === server.serverId) ??
      catalog.find((item) => item.command === server.command);
    if (entry !== undefined) {
      return {
        usable: false,
        intelligence: false,
        message: entry.installable
          ? `LSP server "${server.serverId}" is not installed — install it to get diagnostics`
          : `LSP server "${server.serverId}" is not installed — install it manually: ${entry.install}`,
        candidate: candidateOf(entry, server.serverId, true, false),
      };
    }
  }
  return {
    usable: false,
    intelligence: false,
    message: `LSP server "${server.serverId}" command "${server.command}" not found on this host`,
  };
}

function catalogCandidate(
  catalog: LspCatalogEntry[],
  path: string,
): LspInstallCandidate | undefined {
  const matches = catalog.filter(
    (entry) => !entry.installed && matchesPathExtensions(entry.extensionToLanguage, path),
  );
  const entry =
    matches.find((item) => item.role === 'intelligence' && item.binaryOk) ??
    matches.find((item) => item.role === 'intelligence') ??
    matches.find((item) => item.binaryOk) ??
    matches[0];
  return entry === undefined ? undefined : candidateOf(entry, entry.serverId, false);
}

function candidateOf(
  entry: LspCatalogEntry,
  serverId: string,
  configured: boolean,
  binaryOk: boolean = entry.binaryOk,
): LspInstallCandidate {
  return {
    serverId,
    label: entry.label,
    role: entry.role,
    install: entry.install,
    installable: entry.installable,
    command: entry.command,
    ...(entry.args !== undefined ? { args: entry.args } : {}),
    extensionToLanguage: entry.extensionToLanguage,
    configured,
    binaryOk,
  };
}

function candidateMessage(candidate: LspInstallCandidate): string {
  if (candidate.binaryOk) {
    return `"${candidate.label}" is available on this host but not enabled for this project`;
  }
  if (candidate.installable) {
    return `"${candidate.label}" is not installed`;
  }
  return `"${candidate.label}" is not configured — add it manually: ${candidate.install}`;
}

function noServerMessage(path: string): string {
  const extension = extensionOfPath(path);
  const suffix = extension === undefined ? '(no extension)' : `.${extension}`;
  return `no LSP server for ${suffix} — add one in Settings → LSP or install a plugin that declares lspServers`;
}
