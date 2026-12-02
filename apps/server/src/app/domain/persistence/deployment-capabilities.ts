import type { StorageMode } from './storage-mode.ts';

export type DeploymentFeatureStatus = 'available' | 'unsupported';

export interface DeploymentFeatureGroup {
  readonly id: string;
  readonly title: string;
  readonly status: DeploymentFeatureStatus;
  readonly detail: string;
}

export interface DeploymentCapabilities {
  readonly storageMode: StorageMode;
  readonly groups: readonly DeploymentFeatureGroup[];
}

const ORG_DATA_TITLE =
  'Sources, workspaces, execution profiles, agents, knowledge, memory and add-ons';

export function describeDeploymentCapabilities(mode: StorageMode): DeploymentCapabilities {
  const postgres = mode === 'postgres';
  return {
    storageMode: mode,
    groups: [
      {
        id: 'org-registry',
        title: 'Organizations and nodes',
        status: 'available',
        detail: postgres
          ? 'Stored in the Postgres org and node tables.'
          : 'Stored in the per-org SQLite database.',
      },
      {
        id: 'identity',
        title: 'Accounts, sessions and memberships',
        status: 'available',
        detail: postgres ? 'Stored in the Postgres identity tables.' : 'Stored in identity.db.',
      },
      {
        id: 'machine-settings',
        title: 'Presets, EULA, plugins and machine settings',
        status: 'available',
        detail: postgres ? 'Stored in the Postgres machine tables.' : 'Stored in machine.db.',
      },
      postgres
        ? {
            id: 'org-data',
            title: ORG_DATA_TITLE,
            status: 'unsupported',
            detail:
              'These domains still use the per-org SQLite database, which is not created in Postgres mode. Use STORAGE=sqlite for them, or wait until they are converted to Postgres.',
          }
        : {
            id: 'org-data',
            title: ORG_DATA_TITLE,
            status: 'available',
            detail: 'Stored in the per-org SQLite database.',
          },
    ],
  };
}
