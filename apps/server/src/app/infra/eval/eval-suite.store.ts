import { Injectable } from '@harnesys/brix';
import {
  type CreateEvalSuiteInput,
  CreateEvalSuiteInputSchema,
  type CreateEvalSuiteVersionInput,
  CreateEvalSuiteVersionInputSchema,
  type EvalSuite,
  type EvalSuiteSummary,
  type EvalSuiteVersion,
} from '@harnesys/contracts';
import {
  EvalLabValidation,
  EvalSuiteConflict,
  EvalSuiteNotFound,
} from '../../domain/eval/eval-lab.error.ts';
import { EvalSuiteRepositoryPort } from '../../domain/eval/eval-suite-repository.port.ts';
import { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import { readExecutorFor, writeExecutorFor } from '../org-sqlite/org-executor.ts';
import { isUniqueViolation } from '../persistence/db-constraint.ts';
import { advisoryLock, lockRow } from '../persistence/org-sql.ts';
import { PersistenceProvider } from '../persistence/persistence-provider.ts';
import {
  suiteFromRow,
  summaryFromRow,
  type VersionRow,
  validateDefinitionAndHash,
  versionFromRow,
} from './eval-suite.store.mapping.ts';

@Injectable()
export class EvalSuiteStore extends EvalSuiteRepositoryPort {
  constructor(
    private readonly provider: PersistenceProvider,
    private readonly transactions: OrgTransactionPort,
  ) {
    super();
  }

  override async listSuites(orgId: string): Promise<EvalSuiteSummary[]> {
    const session = await this.provider.openOrg(orgId);
    const read = readExecutorFor(orgId, session);
    const rows = await read
      .selectFrom('eval_suites')
      .selectAll()
      .where('org_id', '=', orgId)
      .orderBy('updated_at', 'desc')
      .orderBy('id', 'desc')
      .execute();
    if (rows.length === 0) {
      return [];
    }
    const versions = await read
      .selectFrom('eval_suite_versions')
      .selectAll()
      .where('org_id', '=', orgId)
      .where((eb) =>
        eb.or(
          rows.map((row) =>
            eb.and([eb('suite_id', '=', row.id), eb('version', '=', row.latest_version)]),
          ),
        ),
      )
      .execute();
    const latestBySuite = new Map<string, VersionRow>();
    for (const version of versions) {
      latestBySuite.set(`${version.suite_id}:${version.version}`, version);
    }
    return rows.map((row) => {
      const latest = latestBySuite.get(`${row.id}:${row.latest_version}`);
      if (latest === undefined) {
        throw new EvalLabValidation('suite_version_not_found', {
          suiteId: row.id,
          version: row.latest_version,
        });
      }
      return summaryFromRow(row, versionFromRow(latest).definition);
    });
  }

  override async getSuite(orgId: string, suiteId: string): Promise<EvalSuite | null> {
    const session = await this.provider.openOrg(orgId);
    const row = await readExecutorFor(orgId, session)
      .selectFrom('eval_suites')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('id', '=', suiteId)
      .executeTakeFirst();
    return row === undefined ? null : suiteFromRow(row);
  }

  override async listVersions(orgId: string, suiteId: string): Promise<EvalSuiteVersion[]> {
    const session = await this.provider.openOrg(orgId);
    const rows = await readExecutorFor(orgId, session)
      .selectFrom('eval_suite_versions')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('suite_id', '=', suiteId)
      .orderBy('version', 'desc')
      .execute();
    return rows.map((row) => versionFromRow(row));
  }

  override async getVersion(
    orgId: string,
    suiteId: string,
    version: number,
  ): Promise<EvalSuiteVersion | null> {
    const session = await this.provider.openOrg(orgId);
    const row = await readExecutorFor(orgId, session)
      .selectFrom('eval_suite_versions')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('suite_id', '=', suiteId)
      .where('version', '=', version)
      .executeTakeFirst();
    return row === undefined ? null : versionFromRow(row);
  }

  override async getLatestVersion(
    orgId: string,
    suiteId: string,
  ): Promise<EvalSuiteVersion | null> {
    const session = await this.provider.openOrg(orgId);
    const suite = await readExecutorFor(orgId, session)
      .selectFrom('eval_suites')
      .select('latest_version')
      .where('org_id', '=', orgId)
      .where('id', '=', suiteId)
      .executeTakeFirst();
    if (suite === undefined) {
      return null;
    }
    const row = await readExecutorFor(orgId, session)
      .selectFrom('eval_suite_versions')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('suite_id', '=', suiteId)
      .where('version', '=', suite.latest_version)
      .executeTakeFirst();
    return row === undefined ? null : versionFromRow(row);
  }

  override async createSuite(
    orgId: string,
    input: CreateEvalSuiteInput,
  ): Promise<EvalSuiteVersion> {
    const parsed = CreateEvalSuiteInputSchema.safeParse(input);
    if (!parsed.success) {
      throw new EvalLabValidation('suite_input_invalid', { issues: parsed.error.issues });
    }
    const data = parsed.data;
    const definition = validateDefinitionAndHash(data.definition, data.hash);
    const definitionJson = JSON.stringify(definition);
    try {
      return await this.transactions.runInTransaction(
        orgId,
        async () => {
          const session = await this.provider.openOrg(orgId);
          const executor = writeExecutorFor(orgId);
          await advisoryLock(executor, session, 'eval_suite_create', orgId);
          const suites = await executor
            .selectFrom('eval_suites')
            .select(['id', 'name'])
            .where('org_id', '=', orgId)
            .execute();
          if (suites.some((suite) => suite.id === data.id)) {
            throw new EvalSuiteConflict('suite_id_conflict', { suiteId: data.id });
          }
          const normalizedName = data.name.trim().toLowerCase();
          const duplicate = suites.find(
            (suite) => suite.name.trim().toLowerCase() === normalizedName,
          );
          if (duplicate !== undefined) {
            throw new EvalSuiteConflict('suite_name_conflict', {
              suiteId: duplicate.id,
              name: data.name,
            });
          }
          await executor
            .insertInto('eval_suites')
            .values({
              org_id: orgId,
              id: data.id,
              name: data.name,
              description: data.description,
              source_kind: data.sourceKind,
              latest_version: 1,
              created_by_user_id: data.createdByUserId,
              created_at: data.createdAt,
              updated_at: data.createdAt,
            })
            .execute();
          const versionRow: VersionRow = {
            org_id: orgId,
            id: data.versionId,
            suite_id: data.id,
            version: 1,
            hash: data.hash,
            definition_json: definitionJson,
            created_by_user_id: data.createdByUserId,
            created_at: data.createdAt,
          };
          await executor.insertInto('eval_suite_versions').values(versionRow).execute();
          return versionFromRow(versionRow);
        },
        'eval suite create',
      );
    } catch (error) {
      if (error instanceof EvalSuiteConflict) {
        throw error;
      }
      if (isUniqueViolation(error)) {
        throw new EvalSuiteConflict('suite_name_conflict', { name: data.name });
      }
      throw error;
    }
  }

  override async createVersion(
    orgId: string,
    suiteId: string,
    input: CreateEvalSuiteVersionInput,
  ): Promise<EvalSuiteVersion> {
    const parsed = CreateEvalSuiteVersionInputSchema.safeParse(input);
    if (!parsed.success) {
      throw new EvalLabValidation('suite_version_input_invalid', {
        issues: parsed.error.issues,
      });
    }
    const data = parsed.data;
    const definition = validateDefinitionAndHash(data.definition, data.hash);
    const definitionJson = JSON.stringify(definition);
    try {
      return await this.transactions.runInTransaction(
        orgId,
        async () => {
          const session = await this.provider.openOrg(orgId);
          const executor = writeExecutorFor(orgId);
          const suite = await lockRow(
            executor
              .selectFrom('eval_suites')
              .selectAll()
              .where('org_id', '=', orgId)
              .where('id', '=', suiteId),
            session,
          ).executeTakeFirst();
          if (suite === undefined) {
            throw new EvalSuiteNotFound(suiteId);
          }
          if (suite.latest_version !== data.baseVersion) {
            throw new EvalSuiteConflict('suite_version_conflict', {
              suiteId,
              baseVersion: data.baseVersion,
              latestVersion: suite.latest_version,
            });
          }
          const nextVersion = suite.latest_version + 1;
          const versionRow: VersionRow = {
            org_id: orgId,
            id: data.id,
            suite_id: suiteId,
            version: nextVersion,
            hash: data.hash,
            definition_json: definitionJson,
            created_by_user_id: data.createdByUserId,
            created_at: data.createdAt,
          };
          await executor.insertInto('eval_suite_versions').values(versionRow).execute();
          await executor
            .updateTable('eval_suites')
            .set({
              name: definition.name,
              description: definition.description,
              latest_version: nextVersion,
              updated_at: data.createdAt,
            })
            .where('org_id', '=', orgId)
            .where('id', '=', suiteId)
            .execute();
          return versionFromRow(versionRow);
        },
        'eval suite create version',
      );
    } catch (error) {
      if (error instanceof EvalSuiteConflict || error instanceof EvalSuiteNotFound) {
        throw error;
      }
      if (isUniqueViolation(error)) {
        throw new EvalSuiteConflict('suite_version_conflict', {
          suiteId,
          baseVersion: data.baseVersion,
        });
      }
      throw error;
    }
  }

  override async deleteSuite(orgId: string, suiteId: string): Promise<void> {
    await this.transactions.runInTransaction(
      orgId,
      async () => {
        const session = await this.provider.openOrg(orgId);
        const executor = writeExecutorFor(orgId);
        const suite = await lockRow(
          executor
            .selectFrom('eval_suites')
            .select('id')
            .where('org_id', '=', orgId)
            .where('id', '=', suiteId),
          session,
        ).executeTakeFirst();
        if (suite === undefined) {
          throw new EvalSuiteNotFound(suiteId);
        }
        await executor
          .deleteFrom('eval_suite_versions')
          .where('org_id', '=', orgId)
          .where('suite_id', '=', suiteId)
          .execute();
        await executor
          .deleteFrom('eval_suites')
          .where('org_id', '=', orgId)
          .where('id', '=', suiteId)
          .execute();
      },
      'eval suite delete',
    );
  }
}
