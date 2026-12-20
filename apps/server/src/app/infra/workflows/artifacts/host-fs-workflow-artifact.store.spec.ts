import { describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { HostFsLayoutPort } from '../../../domain/machine/host-fs-layout.port.ts';
import { HostFsWorkflowArtifactStore } from './host-fs-workflow-artifact.store.ts';

function layoutFor(root: string): HostFsLayoutPort {
  return {
    orgDataDir: (orgId: string) => path.join(root, orgId),
    ensureOrgDataDir: (orgId: string) => {
      // directory is created lazily by the store's mkdir
      void orgId;
    },
  } as unknown as HostFsLayoutPort;
}

describe('HostFsWorkflowArtifactStore', () => {
  test('writes, reads and deletes artifacts inside the org data directory', async () => {
    const root = mkdtempSync(path.join(tmpdir(), 'workflow-artifacts-'));
    try {
      const store = new HostFsWorkflowArtifactStore(layoutFor(root));
      const bytes = new TextEncoder().encode('{"hello":"world"}');
      const stored = await store.write({
        orgId: 'org-1',
        runId: 'run-1',
        artifactId: 'artifact-1',
        contentType: 'application/json',
        bytes,
      });
      expect(stored.storageRef).toBe('workflows/artifacts/artifact-1');
      const read = await store.read('org-1', stored.storageRef);
      expect(new TextDecoder().decode(read)).toBe('{"hello":"world"}');
      await store.delete('org-1', stored.storageRef);
      expect(await store.read('org-1', stored.storageRef)).toBeUndefined();
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test('rejects storage refs escaping the org data dir', async () => {
    const root = mkdtempSync(path.join(tmpdir(), 'workflow-artifacts-'));
    try {
      const store = new HostFsWorkflowArtifactStore(layoutFor(root));
      await expect(
        store.write({
          orgId: 'org-1',
          runId: 'run-1',
          artifactId: '../../../escape',
          contentType: 'text/plain',
          bytes: new Uint8Array([1]),
        }),
      ).rejects.toThrow(/escapes/);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
