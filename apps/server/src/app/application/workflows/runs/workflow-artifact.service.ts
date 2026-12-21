import { Injectable } from '@harnesys/brix';
import { WorkflowArtifactRepositoryPort } from '../../../domain/workflow/run/workflow-artifact-repository.port.ts';
import { WorkflowArtifactStorePort } from '../../../domain/workflow/run/workflow-artifact-store.port.ts';
import { WorkflowClockPort } from '../../../domain/workflow/run/workflow-clock.port.ts';
import { WorkflowArtifactNotFoundException } from '../../../domain/workflow/run/workflow-run.errors.ts';
import type { WorkflowArtifactRecord } from '../../../domain/workflow/run/workflow-run.ts';
import { WorkflowRuntimeSettingsPort } from '../../../domain/workflow/run/workflow-runtime-settings.port.ts';
import { WorkflowEventLogService } from './workflow-event-log.service.ts';

export interface ArtifactSpillResult {
  output: unknown;
  artifactRefs: string[];
  artifactIds: string[];
}

@Injectable()
export class WorkflowArtifactService {
  constructor(
    private readonly artifacts: WorkflowArtifactRepositoryPort,
    private readonly store: WorkflowArtifactStorePort,
    private readonly events: WorkflowEventLogService,
    private readonly settings: WorkflowRuntimeSettingsPort,
    private readonly clock: WorkflowClockPort,
  ) {}

  async maybeSpill(input: {
    orgId: string;
    runId: string;
    stepId?: string;
    pathKey?: string;
    name?: string;
    contentType?: string;
    output: unknown;
  }): Promise<ArtifactSpillResult> {
    const settings = await this.settings.load(input.orgId);
    let serialized: string;
    try {
      serialized = JSON.stringify(input.output ?? null) ?? 'null';
    } catch {
      return { output: input.output, artifactRefs: [], artifactIds: [] };
    }
    const bytes = Buffer.byteLength(serialized, 'utf8');
    if (bytes <= settings.artifactThresholdBytes) {
      return { output: input.output, artifactRefs: [], artifactIds: [] };
    }
    const artifactId = this.clock.newId();
    const contentType = input.contentType ?? 'application/json';
    const stored = await this.store.write({
      orgId: input.orgId,
      runId: input.runId,
      artifactId,
      contentType,
      bytes: new TextEncoder().encode(serialized),
    });
    const record: WorkflowArtifactRecord = {
      id: artifactId,
      orgId: input.orgId,
      runId: input.runId,
      ...(input.stepId === undefined ? {} : { stepId: input.stepId }),
      ...(input.pathKey === undefined ? {} : { pathKey: input.pathKey }),
      name: input.name ?? `${input.pathKey ?? 'output'}.json`,
      storageRef: stored.storageRef,
      bytes,
      contentType,
      retention: settings.artifactRetention,
      createdAt: new Date(this.clock.nowMs()).toISOString(),
    };
    await this.artifacts.insert(record);
    await this.events.record(
      input.runId,
      'artifact.created',
      {
        artifactId,
        ...(input.pathKey === undefined ? {} : { pathKey: input.pathKey }),
        bytes,
        contentType,
        storageRef: stored.storageRef,
      },
      input.orgId,
    );
    return {
      output: { $artifact: artifactId },
      artifactRefs: [artifactId],
      artifactIds: [artifactId],
    };
  }

  async readContent(input: {
    orgId: string;
    artifactId: string;
  }): Promise<{ artifact: WorkflowArtifactRecord; bytes: Uint8Array }> {
    const artifact = await this.artifacts.find(input.orgId, input.artifactId);
    if (artifact === undefined) {
      throw new WorkflowArtifactNotFoundException(input.artifactId);
    }
    const bytes = await this.store.read(input.orgId, artifact.storageRef);
    if (bytes === undefined) {
      throw new WorkflowArtifactNotFoundException(input.artifactId);
    }
    return { artifact, bytes };
  }

  async sweepExpired(limit = 100): Promise<number> {
    const nowIso = new Date(this.clock.nowMs()).toISOString();
    const expired = await this.artifacts.listExpired(nowIso, limit);
    let deleted = 0;
    for (const artifact of expired) {
      await this.store.delete(artifact.orgId, artifact.storageRef);
      if (await this.artifacts.delete(artifact.orgId, artifact.id)) {
        deleted += 1;
      }
    }
    return deleted;
  }
}
