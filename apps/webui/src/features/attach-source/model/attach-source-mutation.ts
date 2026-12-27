import type { Source } from '@harnesys/contracts';
import { attachOrgAddonSource } from '@/shared/api/addon-sources';
import { attachGit, attachLocalFolder, attachSshSource } from '@/shared/api/sources';
import type { AddSourceFieldsOutput } from './add-source-fields';

export function sourceOperationId(): string {
  return crypto.randomUUID();
}

function attachAddonSource(
  orgId: string,
  values: AddSourceFieldsOutput,
  name: string,
  destinationPath: string,
): Promise<Source> {
  return attachOrgAddonSource(orgId, values.addonId ?? '', values.sourceKindId ?? '', {
    folderId: values.folderId ?? '',
    ...(name ? { name } : {}),
    ...(values.accountId ? { accountId: values.accountId } : {}),
    ...(destinationPath ? { destinationPath } : {}),
    ...(values.hostId ? { hostId: values.hostId } : {}),
    uiVisibility: values.uiVisibility,
    operationId: sourceOperationId(),
  });
}

function attachGitSource(
  orgId: string,
  values: AddSourceFieldsOutput,
  name: string,
  destinationPath: string,
): Promise<Source> {
  return attachGit(orgId, {
    url: values.url,
    ...(name ? { name } : {}),
    ...(values.branch ? { branch: values.branch } : {}),
    ...(values.credRef ? { credRef: values.credRef } : {}),
    ...(values.hostId ? { hostId: values.hostId } : {}),
    ...(destinationPath ? { destinationPath } : {}),
    operationId: sourceOperationId(),
    uiVisibility: values.uiVisibility,
  });
}

function attachLocalSource(
  orgId: string,
  values: AddSourceFieldsOutput,
  name: string,
  destinationPath: string,
): Promise<Source> {
  return attachLocalFolder(orgId, {
    absolutePath: destinationPath,
    ...(name ? { name } : {}),
    ...(values.hostId ? { hostId: values.hostId } : {}),
    operationId: sourceOperationId(),
    uiVisibility: values.uiVisibility,
  });
}

export function createSourceFromFields(
  orgId: string | null,
  values: AddSourceFieldsOutput,
): Promise<Source> {
  if (!orgId) {
    return Promise.reject(new Error('No active org'));
  }
  const name = values.name?.trim() ?? '';
  const destinationPath = values.destinationPath.trim();
  if (values.connectionId) {
    return attachSshSource(orgId, {
      connectionId: values.connectionId,
      remotePath: destinationPath,
      ...(name ? { name } : {}),
      uiVisibility: values.uiVisibility,
    });
  }
  if (values.tab === 'addon-cloud' || values.tab === 'addon-git') {
    return attachAddonSource(orgId, values, name, destinationPath);
  }
  if (values.tab === 'git') {
    return attachGitSource(orgId, values, name, destinationPath);
  }
  return attachLocalSource(orgId, values, name, destinationPath);
}
