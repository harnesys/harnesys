import { Injectable } from '@harnesys/brix';
import type { EvalScorecard } from '@harnesys/contracts';
import type { Selectable } from 'kysely';
import {
  EvalScorecardConflict,
  EvalScorecardValidation,
} from '../../domain/eval/eval-lab.error.ts';
import {
  assertEvalScorecardRecordValid,
  type EvalScorecardRecordMeta,
} from '../../domain/eval/eval-scorecard.ts';
import type { InsertEvalScorecardInput } from '../../domain/eval/eval-scorecard-repository.port.ts';
import {
  type EvalScorecardListFilter,
  EvalScorecardRepositoryPort,
} from '../../domain/eval/eval-scorecard-repository.port.ts';
import { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import { readExecutorFor, writeExecutorFor } from '../org-sqlite/org-executor.ts';
import { isUniqueViolation } from '../persistence/db-constraint.ts';
import { PersistenceProvider } from '../persistence/persistence-provider.ts';
import type { EvalScorecardsTable } from '../persistence/schema/org-db.eval-scorecard.ts';

type ScorecardRow = Selectable<EvalScorecardsTable>;

function parseJson(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    throw new EvalScorecardValidation('scorecard_payload_json_invalid');
  }
}

function scorecardFromRow(row: ScorecardRow): EvalScorecard {
  return assertEvalScorecardRecordValid({
    orgId: row.org_id,
    id: row.id,
    benchId: row.bench_id,
    suiteKey: row.suite_key,
    suiteVersion: row.suite_version,
    suiteHash: row.suite_hash,
    variantId: row.variant_id,
    variantHash: row.variant_hash,
    agentId: row.agent_id,
    createdByUserId: row.created_by_user_id,
    createdAt: row.created_at,
    payload: parseJson(row.payload_json),
  });
}

@Injectable()
export class EvalScorecardStore extends EvalScorecardRepositoryPort {
  constructor(
    private readonly provider: PersistenceProvider,
    private readonly transactions: OrgTransactionPort,
  ) {
    super();
  }

  override async insert(orgId: string, input: InsertEvalScorecardInput): Promise<EvalScorecard> {
    const meta: EvalScorecardRecordMeta = {
      orgId,
      id: input.id,
      benchId: input.benchId,
      suiteKey: input.suiteKey,
      suiteVersion: input.suiteVersion,
      suiteHash: input.suiteHash,
      variantId: input.variantId,
      variantHash: input.variantHash,
      agentId: input.agentId,
      createdByUserId: input.createdByUserId,
      createdAt: input.createdAt,
      payload: input.payload,
    };
    const validated = assertEvalScorecardRecordValid(meta);
    if (validated.label !== input.label.trim()) {
      throw new EvalScorecardValidation('scorecard_label_mismatch', { scorecardId: input.id });
    }
    const payloadJson = JSON.stringify(input.payload);
    try {
      await this.transactions.runInTransaction(
        orgId,
        async () => {
          await this.provider.openOrg(orgId);
          const executor = writeExecutorFor(orgId);
          await executor
            .insertInto('eval_scorecards')
            .values({
              org_id: orgId,
              id: input.id,
              bench_id: input.benchId,
              suite_key: input.suiteKey,
              suite_version: input.suiteVersion,
              suite_hash: input.suiteHash,
              variant_id: input.variantId,
              variant_hash: input.variantHash,
              agent_id: input.agentId,
              created_by_user_id: input.createdByUserId,
              payload_json: payloadJson,
              created_at: input.createdAt,
            })
            .execute();
        },
        'eval scorecard insert',
      );
      return validated;
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new EvalScorecardConflict('scorecard_conflict', { scorecardId: input.id });
      }
      throw error;
    }
  }

  override async list(orgId: string, filter?: EvalScorecardListFilter): Promise<EvalScorecard[]> {
    const session = await this.provider.openOrg(orgId);
    let query = readExecutorFor(orgId, session)
      .selectFrom('eval_scorecards')
      .selectAll()
      .where('org_id', '=', orgId);
    if (filter?.agentId !== undefined) {
      query = query.where('agent_id', '=', filter.agentId);
    }
    if (filter?.variantHash !== undefined) {
      query = query.where('variant_hash', '=', filter.variantHash);
    }
    if (filter?.suiteKey !== undefined) {
      query = query.where('suite_key', '=', filter.suiteKey);
    }
    const rows = await query.orderBy('created_at', 'desc').orderBy('id', 'desc').execute();
    return rows.map((row) => scorecardFromRow(row));
  }

  override async get(orgId: string, scorecardId: string): Promise<EvalScorecard | null> {
    const session = await this.provider.openOrg(orgId);
    const row = await readExecutorFor(orgId, session)
      .selectFrom('eval_scorecards')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('id', '=', scorecardId)
      .executeTakeFirst();
    return row === undefined ? null : scorecardFromRow(row);
  }
}
