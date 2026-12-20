import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { Injectable } from '@harnesys/brix';
import { HostFsLayoutPort } from '../../../domain/machine/host-fs-layout.port.ts';
import { WorkflowArtifactStorePort } from '../../../domain/workflow/run/workflow-artifact-store.port.ts';

const ARTIFACT_PREFIX = 'workflows/artifacts';

@Injectable()
export class HostFsWorkflowArtifactStore extends WorkflowArtifactStorePort {
  constructor(private readonly layout: HostFsLayoutPort) {
    super();
  }

  override async write(input: {
    orgId: string;
    runId: string;
    artifactId: string;
    contentType: string;
    bytes: Uint8Array;
  }): Promise<{ storageRef: string }> {
    this.layout.ensureOrgDataDir(input.orgId);
    const storageRef = `${ARTIFACT_PREFIX}/${input.artifactId}`;
    const target = this.resolve(input.orgId, storageRef);
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, input.bytes);
    return { storageRef };
  }

  override async read(orgId: string, storageRef: string): Promise<Uint8Array | undefined> {
    try {
      const target = this.resolve(orgId, storageRef);
      return new Uint8Array(await readFile(target));
    } catch {
      return undefined;
    }
  }

  override async delete(orgId: string, storageRef: string): Promise<void> {
    try {
      await rm(this.resolve(orgId, storageRef), { force: true });
    } catch {
      // already gone
    }
  }

  private resolve(orgId: string, storageRef: string): string {
    const root = path.resolve(this.layout.orgDataDir(orgId));
    const target = path.resolve(root, storageRef);
    if (target !== root && !target.startsWith(`${root}${path.sep}`)) {
      throw new Error(`workflow artifact storage ref escapes org data dir: ${storageRef}`);
    }
    return target;
  }
}
