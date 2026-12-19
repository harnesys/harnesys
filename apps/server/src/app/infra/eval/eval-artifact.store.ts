import { randomUUID } from 'node:crypto';
import { Injectable } from '@harnesys/brix';
import { type EvalTrialArtifact, EvalTrialArtifactSchema } from '@harnesys/contracts';
import type { Selectable } from 'kysely';
import type { EvalArtifactManifest } from '../../domain/eval/eval-artifact.port.ts';
import {
  type EvalArtifactListFilter,
  EvalArtifactRepositoryPort,
} from '../../domain/eval/eval-artifact-repository.port.ts';
import { publishEvalBenchChange } from '../../domain/eval/eval-bench-change.ts';
import { EvalEventHubPort } from '../../domain/eval/eval-event-hub.port.ts';
import { EvalArtifactValidation } from '../../domain/eval/eval-lab.error.ts';
import { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import { readExecutorFor, writeExecutorFor } from '../org-sqlite/org-executor.ts';
import { PersistenceProvider } from '../persistence/persistence-provider.ts';
import type { EvalTrialArtifactsTable } from '../persistence/schema/org-db.eval-lab.ts';
import { loadGradeSubjectContext } from './eval-grade.store.context.ts';

type ArtifactRow = Selectable<EvalTrialArtifactsTable>;

function artifactFromRow(row: ArtifactRow): EvalTrialArtifact {
  const parsed = EvalTrialArtifactSchema.safeParse({
    id: row.id,
    orgId: row.org_id,
    benchId: row.bench_id,
    trialId: row.trial_id,
    runId: row.run_id,
    kind: row.kind,
    path: row.path,
    sha256: row.sha256,
    sizeBytes: row.size_bytes,
    contentText: row.content_text,
    truncated: row.truncated !== 0,
    createdAt: row.created_at,
  });
  if (!parsed.success) {
    throw new EvalArtifactValidation('artifact_invalid', { issues: parsed.error.issues });
  }
  return parsed.data;
}

@Injectable()
export class EvalArtifactStore extends EvalArtifactRepositoryPort {
  constructor(
    private readonly provider: PersistenceProvider,
    private readonly transactions: OrgTransactionPort,
    private readonly hub?: EvalEventHubPort,
  ) {
    super();
  }

  override async persist(
    orgId: string,
    benchId: string,
    trialId: string,
    runId: string,
    manifest: EvalArtifactManifest,
  ): Promise<void> {
    await this.transactions.runInTransaction(
      orgId,
      async () => {
        const session = await this.provider.openOrg(orgId);
        const executor = writeExecutorFor(orgId);
        await loadGradeSubjectContext({ orgId, benchId, trialId, runId, executor, session });
        const createdAt = new Date().toISOString();
        for (const artifact of manifest.artifacts) {
          const row: ArtifactRow = {
            org_id: orgId,
            id: randomUUID(),
            bench_id: benchId,
            trial_id: trialId,
            run_id: runId,
            kind: artifact.kind,
            path: artifact.path,
            sha256: artifact.sha256,
            size_bytes: artifact.sizeBytes,
            content_text: artifact.contentText,
            truncated: artifact.truncated ? 1 : 0,
            created_at: createdAt,
          };
          artifactFromRow(row);
          await executor.insertInto('eval_trial_artifacts').values(row).execute();
        }
      },
      'eval artifact persist',
    );
    if (manifest.artifacts.length > 0) {
      publishEvalBenchChange(this.hub, orgId, benchId, 'trial.updated', { trialId, runId });
    }
  }

  override async listArtifacts(
    orgId: string,
    benchId: string,
    filter?: EvalArtifactListFilter,
  ): Promise<EvalTrialArtifact[]> {
    const session = await this.provider.openOrg(orgId);
    let query = readExecutorFor(orgId, session)
      .selectFrom('eval_trial_artifacts')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('bench_id', '=', benchId);
    if (filter?.trialId !== undefined) {
      query = query.where('trial_id', '=', filter.trialId);
    }
    if (filter?.runId !== undefined) {
      query = query.where('run_id', '=', filter.runId);
    }
    const rows = await query.orderBy('created_at', 'asc').orderBy('id', 'asc').execute();
    return rows.map((row) => artifactFromRow(row));
  }
}
