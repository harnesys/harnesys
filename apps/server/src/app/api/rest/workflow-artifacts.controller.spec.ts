import { describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createRuntimeHarness } from '../../application/workflows/runs/workflow-runtime.fixture.ts';
import { WorkflowAuditService } from '../../application/workflows/runs/workflow-audit.service.ts';
import { WorkflowArtifactService } from '../../application/workflows/runs/workflow-artifact.service.ts';
import type { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import { HostFsWorkflowArtifactStore } from '../../infra/workflows/artifacts/host-fs-workflow-artifact.store.ts';
import { WorkflowArtifactsController } from './workflow-artifacts.controller.ts';

function layoutFor(root: string): HostFsLayoutPort {
  return {
    orgDataDir: (orgId: string) => path.join(root, orgId),
    ensureOrgDataDir: () => {},
  } as unknown as HostFsLayoutPort;
}

describe('WorkflowArtifactsController', () => {
  test('serves stored artifact bytes with content type and audits the read', async () => {
    const root = mkdtempSync(path.join(tmpdir(), 'workflow-artifact-http-'));
    try {
      const h = createRuntimeHarness();
      const store = new HostFsWorkflowArtifactStore(layoutFor(root));
      const service = new WorkflowArtifactService(
        h.artifacts,
        store,
        h.events,
        h.settings,
        h.clock,
      );
      const audit = new WorkflowAuditService(h.audit, h.clock, h.logger);
      const controller = new WorkflowArtifactsController(service, h.actorsResolver, audit);
      const artifactId = crypto.randomUUID();
      const bytes = new TextEncoder().encode('{"rows":[1,2,3]}');
      const stored = await store.write({
        orgId: h.orgId,
        runId: crypto.randomUUID(),
        artifactId,
        contentType: 'application/json',
        bytes,
      });
      await h.artifacts.insert({
        id: artifactId,
        orgId: h.orgId,
        runId: crypto.randomUUID(),
        name: 'output.json',
        storageRef: stored.storageRef,
        bytes: bytes.length,
        contentType: 'application/json',
        retention: '30d',
        createdAt: '2026-01-02T03:04:05.000Z',
      });
      const principal = {
        kind: 'user' as const,
        userId: h.userId,
        capabilities: ['desk.read'],
        orgId: h.orgId,
      };
      const response = await controller.content(h.orgId, artifactId, principal);
      expect(response.headers.get('content-type')).toBe('application/json');
      expect(response.headers.get('content-disposition')).toBe('inline');
      expect(response.headers.get('cache-control')).toBe('private, no-store');
      expect(new TextDecoder().decode(new Uint8Array(await response.arrayBuffer()))).toBe(
        '{"rows":[1,2,3]}',
      );
      expect(h.audit.rows).toContainEqual(
        expect.objectContaining({
          action: 'workflow_artifact_read',
          resource: artifactId,
          actorId: h.actorRef.id,
          result: 'ok',
        }),
      );

      await expect(controller.content(h.orgId, crypto.randomUUID(), principal)).rejects.toMatchObject(
        { errorCode: 'ENTITY_NOT_FOUND', details: { artifactId: expect.any(String) } },
      );
      await expect(controller.content('other-org', artifactId, principal)).rejects.toMatchObject({
        errorCode: 'ENTITY_NOT_FOUND',
      });
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test('reports 404 when artifact metadata exists but storage bytes are missing', async () => {
    const root = mkdtempSync(path.join(tmpdir(), 'workflow-artifact-http-'));
    try {
      const h = createRuntimeHarness();
      const store = new HostFsWorkflowArtifactStore(layoutFor(root));
      const service = new WorkflowArtifactService(
        h.artifacts,
        store,
        h.events,
        h.settings,
        h.clock,
      );
      const audit = new WorkflowAuditService(h.audit, h.clock, h.logger);
      const controller = new WorkflowArtifactsController(service, h.actorsResolver, audit);
      const artifactId = crypto.randomUUID();
      await h.artifacts.insert({
        id: artifactId,
        orgId: h.orgId,
        runId: crypto.randomUUID(),
        name: 'missing.json',
        storageRef: `workflows/artifacts/${artifactId}`,
        bytes: 10,
        contentType: 'application/json',
        retention: '30d',
        createdAt: '2026-01-02T03:04:05.000Z',
      });
      await expect(
        controller.content(h.orgId, artifactId, {
          kind: 'user',
          userId: h.userId,
          capabilities: ['desk.read'],
          orgId: h.orgId,
        }),
      ).rejects.toMatchObject({ errorCode: 'ENTITY_NOT_FOUND' });
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
