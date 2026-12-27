import { getActiveOrgId } from '@/shared/api/active-org';
import { getOrgLsp, getSourceLsp, putSourceLsp, restartOrgLspServer } from '@/shared/api/org-lsp';
import { findServersForPath } from './lsp-path';

export async function restartLspForPath(orgId: string, path: string): Promise<void> {
  const list = await getOrgLsp(orgId);
  const servers = findServersForPath(list.servers, path).filter((server) => !server.disabled);
  if (servers.length === 0) {
    throw new Error(`no enabled LSP server for file: ${path}`);
  }
  await Promise.all(servers.map((server) => restartOrgLspServer(orgId, server.serverId)));
}

export async function restartLspForActiveOrg(path: string): Promise<void> {
  const orgId = getActiveOrgId();
  if (!orgId) {
    throw new Error('no active org');
  }
  await restartLspForPath(orgId, path);
}

export async function restartLspForSource(
  orgId: string,
  sourceId: string,
  path: string,
): Promise<void> {
  const [orgList, sourceList] = await Promise.all([
    getOrgLsp(orgId),
    getSourceLsp(orgId, sourceId),
  ]);
  const sourceMatches = findServersForPath(
    sourceList.servers.filter((server) => server.origin === 'file' && !server.disabled),
    path,
  );
  if (sourceMatches.length > 0) {
    await putSourceLsp(orgId, sourceId, sourceList.raw ?? {});
    return;
  }
  const orgMatches = findServersForPath(orgList.servers, path).filter((server) => !server.disabled);
  if (orgMatches.length === 0) {
    throw new Error(`no enabled LSP server for file: ${path}`);
  }
  await Promise.all(orgMatches.map((server) => restartOrgLspServer(orgId, server.serverId)));
}
