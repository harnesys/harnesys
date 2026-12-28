import { describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { WorkflowArtifactService } from '../../application/workflows/runs/workflow-artifact.service.ts';
import { WorkflowAuditService } from '../../application/workflows/runs/workflow-audit.service.ts';
import { createRuntimeHarness } from '../../application/workflows/runs/workflow-runtime.fixture.ts';
import { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import { HostFsWorkflowArtifactStore } from '../../infra/workflows/artifacts/host-fs-workflow-artifact.store.ts';
import { WorkflowArtifactsController } from './workflow-artifacts.controller.ts';

function notUsed(): never {
  throw new Error('not used in workflow artifacts controller spec');
}

class TestLayout extends HostFsLayoutPort {
  constructor(private readonly root: string) {
    super();
  }

  override orgDataDir(orgId: string): string {
    return path.join(this.root, orgId);
  }

  override ensureOrgDataDir(): void {}

  home(): string {
    return notUsed();
  }
  configPath(): string {
    return notUsed();
  }
  machinePath(): string {
    return notUsed();
  }
  machineDbPath(): string {
    return notUsed();
  }
  identityDbPath(): string {
    return notUsed();
  }
  marketplacesDir(): string {
    return notUsed();
  }
  marketplaceInstallPath(): string {
    return notUsed();
  }
  orgDir(): string {
    return notUsed();
  }
  orgDbPath(): string {
    return notUsed();
  }
  orgSourcesDir(): string {
    return notUsed();
  }
  orgWorkspaceSourcePath(): string {
    return notUsed();
  }
  skillsDir(): string {
    return notUsed();
  }
  systemSkillsDir(): string {
    return notUsed();
  }
  hostAgentSkillsDir(): string {
    return notUsed();
  }
  orgSettingsPath(): string {
    return notUsed();
  }
  skillsStagingDir(): string {
    return notUsed();
  }
  mcpConfigPath(): string {
    return notUsed();
  }
  pluginsDir(): string {
    return notUsed();
  }
  pluginsDataDir(): string {
    return notUsed();
  }
  lspConfigPath(): string {
    return notUsed();
  }
  threadDir(): string {
    return notUsed();
  }
  nodesDir(): string {
    return notUsed();
  }
  nodeIdentityPath(): string {
    return notUsed();
  }
  runDir(): string {
    return notUsed();
  }
  ensureHome(): void {}
  ensureMarketplacesDir(): string {
    return notUsed();
  }
  ensureOrgDir(): void {}
  ensureOrgSourcesDir(): string {
    return notUsed();
  }
  ensureOrgWorkspaceSource(): string {
    return notUsed();
  }
  ensureSkillsDir(): string {
    return notUsed();
  }
  ensurePluginsDir(): string {
    return notUsed();
  }
  ensureThreadDir(): string {
    return notUsed();
  }
  ensureNodesDir(): void {}
  ensureRunDir(): string {
    return notUsed();
  }
  removeOrgDir(): void {}
  removeOrgDataDir(): void {}
}

describe('WorkflowArtifactsController', () => {
  test('serves stored artifact bytes with content type and audits the read', async () => {
    const root = mkdtempSync(path.join(tmpdir(), 'workflow-artifact-http-'));
    try {
      const h = createRuntimeHarness();
      const store = new HostFsWorkflowArtifactStore(new TestLayout(root));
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
        isHostAdmin: false,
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

      await expect(
        controller.content(h.orgId, crypto.randomUUID(), principal),
      ).rejects.toMatchObject({
        errorCode: 'ENTITY_NOT_FOUND',
        details: { artifactId: expect.any(String) },
      });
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
      const store = new HostFsWorkflowArtifactStore(new TestLayout(root));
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
          isHostAdmin: false,
        }),
      ).rejects.toMatchObject({ errorCode: 'ENTITY_NOT_FOUND' });
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
