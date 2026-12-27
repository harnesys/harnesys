import { z } from 'zod';

export type AddSourceTab = 'folder' | 'git' | 'addon-cloud' | 'addon-git';

export interface AddSourceSeed {
  tab?: AddSourceTab;
  hostId?: string;
  connectionId?: string;
}

export interface AddonSourceSelection {
  addonId: string;
  sourceKindId: string;
  folderId: string;
  name: string;
  accountId?: string;
}

export const addSourceFieldsSchema = z
  .object({
    tab: z.enum(['folder', 'git', 'addon-cloud', 'addon-git']),
    destinationPath: z.string().trim(),
    url: z.string().trim(),
    name: z.string().trim().optional(),
    branch: z.string().trim().optional(),
    credRef: z.string().trim().optional(),
    hostId: z.string().trim().optional(),
    connectionId: z.string().trim().optional(),
    addonId: z.string().trim().optional(),
    sourceKindId: z.string().trim().optional(),
    folderId: z.string().trim().optional(),
    accountId: z.string().trim().optional(),
    uiVisibility: z.enum(['org', 'host']),
  })
  .superRefine((values, ctx) => {
    if (values.tab === 'folder' && values.destinationPath.length === 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['destinationPath'],
        message: 'Folder path required',
      });
    }
    if (values.tab === 'folder' && values.connectionId && !values.destinationPath.startsWith('/')) {
      ctx.addIssue({
        code: 'custom',
        path: ['destinationPath'],
        message: 'Use an absolute path on the SSH host',
      });
    }
    if (values.tab === 'git' && values.url.length === 0) {
      ctx.addIssue({ code: 'custom', path: ['url'], message: 'Repository URL required' });
    }
    if (values.tab === 'git' && values.connectionId) {
      ctx.addIssue({
        code: 'custom',
        path: ['hostId'],
        message: 'Remote Git needs this machine or a fleet node, not SSH',
      });
    }
    if (values.tab === 'addon-cloud' && values.connectionId) {
      ctx.addIssue({
        code: 'custom',
        path: ['hostId'],
        message: 'Add-on cloud sources run on the add-on host',
      });
    }
    if (values.tab === 'addon-cloud' || values.tab === 'addon-git') {
      if (!values.addonId) {
        ctx.addIssue({ code: 'custom', path: ['addonId'], message: 'Choose an add-on source' });
      }
      if (!values.sourceKindId) {
        ctx.addIssue({
          code: 'custom',
          path: ['sourceKindId'],
          message: 'Choose an add-on source kind',
        });
      }
      if (!values.folderId) {
        ctx.addIssue({
          code: 'custom',
          path: ['folderId'],
          message: 'Choose a folder or repository',
        });
      }
    }
    if (
      values.uiVisibility === 'host' &&
      (values.tab === 'addon-cloud' || values.tab === 'addon-git' || values.connectionId)
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['uiVisibility'],
        message:
          values.tab === 'addon-cloud' || values.tab === 'addon-git'
            ? 'Add-on sources are visible to the organization'
            : 'SSH sources are visible to the organization',
      });
    }
    if (values.destinationPath.length > 0 && !values.destinationPath.startsWith('/')) {
      ctx.addIssue({
        code: 'custom',
        path: ['destinationPath'],
        message: 'Destination must be an absolute path',
      });
    }
  });

export type AddSourceFieldsInput = z.input<typeof addSourceFieldsSchema>;
export type AddSourceFieldsOutput = z.output<typeof addSourceFieldsSchema>;

export function emptyAddSourceFields(seed: AddSourceSeed = {}): AddSourceFieldsInput {
  const hostId = seed.hostId?.trim() ?? '';
  const connectionId = seed.connectionId?.trim() ?? '';
  return {
    tab: connectionId ? 'folder' : (seed.tab ?? 'folder'),
    destinationPath: '',
    url: '',
    name: '',
    branch: '',
    credRef: '',
    uiVisibility: 'org',
    ...(hostId && !connectionId ? { hostId } : {}),
    ...(connectionId ? { connectionId } : {}),
  };
}

export function tabLabel(tab: AddSourceTab): string {
  if (tab === 'folder') {
    return 'Folder';
  }
  if (tab === 'git') {
    return 'Remote Git';
  }
  if (tab === 'addon-cloud') {
    return 'Add-on cloud';
  }
  return 'Add-on Git';
}

export function defaultNameFromUrl(url: string): string {
  const trimmed = url.trim().replace(/\/+$/, '');
  if (trimmed.length === 0) {
    return '';
  }
  const last = trimmed.split(/[/:]/).pop() ?? '';
  return last.replace(/\.git$/i, '');
}
