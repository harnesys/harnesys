import { describe, expect, test } from 'bun:test';
import { GetDeploymentCapabilitiesUseCase } from '../../application/capabilities/get-deployment-capabilities.use-case.ts';
import { DeploymentStoragePort } from '../../domain/persistence/deployment-storage.port.ts';
import type { StorageMode } from '../../domain/persistence/storage-mode.ts';
import { HealthController } from './health.controller.ts';

class FixedStorage extends DeploymentStoragePort {
  constructor(private readonly fixed: StorageMode) {
    super();
  }

  mode(): StorageMode {
    return this.fixed;
  }
}

function healthFor(mode: StorageMode): HealthController {
  return new HealthController(new GetDeploymentCapabilitiesUseCase(new FixedStorage(mode)));
}

describe('HealthController deployment capabilities', () => {
  test('reports sqlite storage and a non-empty feature list', () => {
    const body = healthFor('sqlite').check();

    expect(body.status).toBe('ok');
    expect(body.storage.storageMode).toBe('sqlite');
    expect(body.storage.groups.length).toBeGreaterThan(0);
    expect(body.storage.groups.every((group) => group.status === 'available')).toBe(true);
  });

  test('reports postgres storage with org data available', () => {
    const body = healthFor('postgres').check();

    expect(body.storage.storageMode).toBe('postgres');
    expect(body.storage.groups.length).toBeGreaterThan(0);
    expect(body.storage.groups.every((group) => group.status === 'available')).toBe(true);
    expect(body.storage.groups).toContainEqual(
      expect.objectContaining({
        id: 'org-data',
        status: 'available',
        detail: expect.stringContaining('Postgres'),
      }),
    );
    expect(body.storage.groups).toContainEqual(
      expect.objectContaining({ id: 'identity', status: 'available' }),
    );
  });
});
