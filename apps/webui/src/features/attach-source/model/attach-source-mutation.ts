import type { Source } from '@harnesys/contracts';
import { attachGit, attachLocalFolder, attachSshSource } from '@/shared/api/sources';
import type { AddSourceFieldsOutput } from './add-source-fields';

export function createSourceFromFields(
  orgId: string | null,
  values: AddSourceFieldsOutput,
): Promise<Source> {
  if (!orgId) {
    return Promise.reject(new Error('No active org'));
  }
  if (values.connectionId) {
    return attachSshSource(orgId, {
      connectionId: values.connectionId,
      remotePath: values.absolutePath,
      ...(values.name ? { name: values.name } : {}),
      uiVisibility: values.uiVisibility,
    });
  }
  if (values.tab === 'git') {
    return attachGit(orgId, {
      url: values.url,
      ...(values.name ? { name: values.name } : {}),
      ...(values.branch ? { branch: values.branch } : {}),
      ...(values.credRef ? { credRef: values.credRef } : {}),
      ...(values.hostId ? { hostId: values.hostId } : {}),
      uiVisibility: values.uiVisibility,
    });
  }
  return attachLocalFolder(orgId, {
    absolutePath: values.absolutePath,
    ...(values.name ? { name: values.name } : {}),
    ...(values.hostId ? { hostId: values.hostId } : {}),
    uiVisibility: values.uiVisibility,
  });
}
