import { getActiveOrgId } from '@/shared/api/active-org';
import { getOrgLsp, restartOrgLspServer } from '@/shared/api/org-lsp';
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
