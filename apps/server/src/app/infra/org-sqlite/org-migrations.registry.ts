import type { Database } from 'bun:sqlite';
import type { UserActorSeed } from '../identity-sqlite/identity-user-actor-seed.ts';
import {
  ACTOR_LAST_SEEN_MIGRATION_VERSION,
  applyActorLastSeenMigration,
} from './org-migrations.actor-last-seen.ts';
import {
  AGENT_OWNERSHIP_MIGRATION_VERSION,
  applyAgentOwnershipMigration,
} from './org-migrations.agent-ownership.ts';
import { ARCHIVE_MIGRATION_VERSION, applyArchiveMigration } from './org-migrations.archive.ts';
import {
  ARCHIVE_ORPHAN_EVAL_THREADS_MIGRATION_VERSION,
  applyArchiveOrphanEvalThreadsMigration,
} from './org-migrations.archive-orphan-eval.ts';
import {
  ASSIGNMENTS_MIGRATION_VERSION,
  applyAssignmentsMigration,
  prepareAssignmentsMigration,
} from './org-migrations.assignments.ts';
import {
  applyDropDeltaEventsMigration,
  DROP_DELTA_EVENTS_MIGRATION_VERSION,
} from './org-migrations.drop-deltas.ts';
import {
  applyEscalationSeedStateMigration,
  ESCALATION_SEED_STATE_MIGRATION_VERSION,
} from './org-migrations.escalation-seed.ts';
import {
  applyEscalationsMigration,
  ESCALATIONS_MIGRATION_VERSION,
} from './org-migrations.escalations.ts';
import {
  applyEvalBenchMigration,
  EVAL_BENCH_MIGRATION_VERSION,
} from './org-migrations.eval-bench.ts';
import { applyEvalLabMigration, EVAL_LAB_MIGRATION_VERSION } from './org-migrations.eval-lab.ts';
import {
  applyEvalParticipantRunnerOptionsMigration,
  EVAL_PARTICIPANT_RUNNER_OPTIONS_MIGRATION_VERSION,
} from './org-migrations.eval-participant-runner-options.ts';
import * as sc from './org-migrations.eval-scorecards.ts';
import { applyFeedsMigration, FEEDS_MIGRATION_VERSION } from './org-migrations.feeds.ts';
import {
  applyFeedsArchiveMigration,
  FEEDS_ARCHIVE_MIGRATION_VERSION,
} from './org-migrations.feeds-archive.ts';
import * as prefs from './org-migrations.feeds-user-prefs.ts';
import {
  applyGraphModelsMigration,
  GRAPH_MODELS_MIGRATION_VERSION,
} from './org-migrations.graph-models.ts';
import {
  applyIssueExecutionUniqueMigration,
  ISSUE_EXECUTION_UNIQUE_MIGRATION_VERSION,
} from './org-migrations.issue-execution-unique.ts';
import {
  applyIssueHierarchyTypesMigration,
  ISSUE_HIERARCHY_TYPES_MIGRATION_VERSION,
  prepareIssueHierarchyTypesMigration,
} from './org-migrations.issue-hierarchy-types.ts';
import {
  applyIssueReliabilityMigration,
  ISSUE_RELIABILITY_MIGRATION_VERSION,
} from './org-migrations.issue-reliability.ts';
import {
  applyIssueScriptsMigration,
  ISSUE_SCRIPTS_MIGRATION_VERSION,
} from './org-migrations.issue-scripts.ts';
import {
  applyIssueScriptsSettlementMigration,
  ISSUE_SCRIPTS_SETTLEMENT_MIGRATION_VERSION,
} from './org-migrations.issue-scripts-settlement.ts';
import {
  applyIssueSearchFtsMigration,
  ISSUE_SEARCH_FTS_MIGRATION_VERSION,
} from './org-migrations.issue-search-fts.ts';
import {
  applyIssueStartDateMigration,
  ISSUE_START_DATE_MIGRATION_VERSION,
} from './org-migrations.issue-start-date.ts';
import {
  applyIssueVerdictMigration,
  ISSUE_VERDICT_MIGRATION_VERSION,
} from './org-migrations.issue-verdict.ts';
import {
  applyMemoryPromotedBackfill,
  applyMemoryPromotedMigration,
  applyMemoryTriageRubricReset,
  MEMORY_PROMOTED_BACKFILL_VERSION,
  MEMORY_PROMOTED_MIGRATION_VERSION,
} from './org-migrations.memory-promoted.ts';
import {
  applyModelConcurrencyMigration,
  MODEL_CONCURRENCY_MIGRATION_VERSION,
} from './org-migrations.model-concurrency.ts';
import {
  applyModelConcurrencyOwnerMigration,
  MODEL_CONCURRENCY_OWNER_MIGRATION_VERSION,
} from './org-migrations.model-concurrency-owner.ts';
import {
  applyNotificationDeliveryMigration,
  NOTIFICATION_DELIVERY_MIGRATION_VERSION,
} from './org-migrations.notification-delivery.ts';
import {
  applyNotificationDeliveryV2Migration,
  NOTIFICATION_DELIVERY_V2_MIGRATION_VERSION,
} from './org-migrations.notification-delivery-v2.ts';
import {
  applyNotificationsMigration,
  NOTIFICATIONS_MIGRATION_VERSION,
} from './org-migrations.notifications.ts';
import * as pui from './org-migrations.partial-unique-indexes.ts';
import * as prompts from './org-migrations.prompts.ts';
import * as prl from './org-migrations.provider-rate-limits.ts';
import * as rules from './org-migrations.rules.ts';
import * as rc from './org-migrations.run-concurrency.ts';
import * as rl from './org-migrations.run-locators.ts';
import * as rsa from './org-migrations.run-started-at.ts';
import * as sa from './org-migrations.sidebar-archive.ts';
import {
  applyStructureMigration,
  prepareStructureMigration,
  STRUCTURE_MIGRATION_VERSION,
} from './org-migrations.structure.ts';
import {
  applyThreadIssueTitlesMigration,
  THREAD_ISSUE_TITLES_MIGRATION_VERSION,
} from './org-migrations.thread-issue-titles.ts';
import {
  applyThreadKindsMigration,
  THREAD_KINDS_MIGRATION_VERSION,
} from './org-migrations.thread-kinds.ts';
import * as tmr from './org-migrations.thread-message-ratings.ts';
import {
  applyThreadOriginMigration,
  THREAD_ORIGIN_MIGRATION_VERSION,
} from './org-migrations.thread-origin.ts';
import {
  applyThreadSearchFtsMigration,
  THREAD_SEARCH_FTS_MIGRATION_VERSION,
} from './org-migrations.thread-search-fts.ts';
import {
  applyThreadsMigration,
  prepareThreadsMigration,
  THREADS_MIGRATION_VERSION,
} from './org-migrations.threads.ts';
import {
  applyWorkflowsMigration,
  WORKFLOWS_MIGRATION_VERSION,
} from './org-migrations.workflows.ts';
import {
  applyWorkflowStepsPendingIdempotencyMigration,
  WORKFLOW_STEPS_PENDING_IDEMPOTENCY_MIGRATION_VERSION,
} from './org-migrations.workflows-steps-pending-idempotency.ts';
import { applyActorsMigration } from './org-sql-actors.ts';
export const ACTORS_MIGRATION_VERSION = '0042_actors';
export interface OrgMigrationContext {
  orgId: string;
  userActorSeeds: readonly UserActorSeed[];
}
export interface OrgSqliteMigration {
  version: string;
  run: (sqlite: Database, context: OrgMigrationContext) => void;
  prepare?: (sqlite: Database, orgId: string) => void;
  destructive?: boolean;
}
export const ORG_SQLITE_MIGRATIONS: readonly OrgSqliteMigration[] = [
  {
    version: ACTORS_MIGRATION_VERSION,
    run: (sqlite, context) => {
      applyActorsMigration(sqlite, context.orgId, context.userActorSeeds);
    },
  },
  {
    version: STRUCTURE_MIGRATION_VERSION,
    destructive: true,
    prepare: prepareStructureMigration,
    run: applyStructureMigration,
  },
  {
    version: NOTIFICATIONS_MIGRATION_VERSION,
    run: applyNotificationsMigration,
  },
  {
    version: ASSIGNMENTS_MIGRATION_VERSION,
    destructive: true,
    prepare: prepareAssignmentsMigration,
    run: applyAssignmentsMigration,
  },
  {
    version: ESCALATIONS_MIGRATION_VERSION,
    run: applyEscalationsMigration,
  },
  { version: rules.RULE_TARGETS_MIGRATION_VERSION, run: rules.applyRuleTargetsMigration },
  {
    version: THREADS_MIGRATION_VERSION,
    destructive: true,
    prepare: prepareThreadsMigration,
    run: applyThreadsMigration,
  },
  {
    version: ESCALATION_SEED_STATE_MIGRATION_VERSION,
    run: applyEscalationSeedStateMigration,
  },
  {
    version: '0050_queue_mentions',
    run: (sqlite) => {
      const columns = sqlite.query('PRAGMA table_info(thread_message_queue)').all() as Array<{
        name: string;
      }>;
      if (columns.length > 0 && !columns.some((column) => column.name === 'mentioned_actor_ids')) {
        sqlite.exec('ALTER TABLE thread_message_queue ADD COLUMN mentioned_actor_ids TEXT');
      }
    },
  },
  {
    version: AGENT_OWNERSHIP_MIGRATION_VERSION,
    run: applyAgentOwnershipMigration,
  },
  {
    version: GRAPH_MODELS_MIGRATION_VERSION,
    run: applyGraphModelsMigration,
  },
  {
    version: THREAD_ISSUE_TITLES_MIGRATION_VERSION,
    run: applyThreadIssueTitlesMigration,
  },
  {
    version: THREAD_KINDS_MIGRATION_VERSION,
    run: applyThreadKindsMigration,
  },
  {
    version: THREAD_ORIGIN_MIGRATION_VERSION,
    run: applyThreadOriginMigration,
  },
  { version: rl.RUN_THREAD_LOCATORS_MIGRATION_VERSION, run: rl.applyRunThreadLocatorsMigration },
  {
    version: DROP_DELTA_EVENTS_MIGRATION_VERSION,
    run: applyDropDeltaEventsMigration,
  },
  {
    version: ACTOR_LAST_SEEN_MIGRATION_VERSION,
    run: applyActorLastSeenMigration,
  },
  {
    version: ISSUE_RELIABILITY_MIGRATION_VERSION,
    run: applyIssueReliabilityMigration,
  },
  {
    version: ISSUE_START_DATE_MIGRATION_VERSION,
    run: applyIssueStartDateMigration,
  },
  {
    version: ISSUE_HIERARCHY_TYPES_MIGRATION_VERSION,
    destructive: true,
    prepare: prepareIssueHierarchyTypesMigration,
    run: applyIssueHierarchyTypesMigration,
  },
  {
    version: ISSUE_VERDICT_MIGRATION_VERSION,
    run: applyIssueVerdictMigration,
  },
  { version: rc.RUN_CONCURRENCY_MIGRATION_VERSION, run: rc.applyRunConcurrencyMigration },
  {
    version: MODEL_CONCURRENCY_MIGRATION_VERSION,
    run: (sqlite, { orgId }) => {
      applyModelConcurrencyMigration(sqlite, orgId);
    },
  },
  {
    version: MODEL_CONCURRENCY_OWNER_MIGRATION_VERSION,
    run: applyModelConcurrencyOwnerMigration,
  },
  { version: rsa.RUN_STARTED_AT_MIGRATION_VERSION, run: rsa.applyRunStartedAtMigration },
  {
    version: ISSUE_EXECUTION_UNIQUE_MIGRATION_VERSION,
    run: applyIssueExecutionUniqueMigration,
  },
  {
    version: prl.PROVIDER_RATE_LIMITS_MIGRATION_VERSION,
    run: prl.applyProviderRateLimitsMigration,
  },
  { version: NOTIFICATION_DELIVERY_MIGRATION_VERSION, run: applyNotificationDeliveryMigration },
  {
    version: NOTIFICATION_DELIVERY_V2_MIGRATION_VERSION,
    run: applyNotificationDeliveryV2Migration,
  },
  { version: EVAL_BENCH_MIGRATION_VERSION, run: applyEvalBenchMigration },
  { version: EVAL_LAB_MIGRATION_VERSION, run: applyEvalLabMigration },
  { version: sc.EVAL_SCORECARDS_MIGRATION_VERSION, run: sc.applyEvalScorecardsMigration },
  {
    version: EVAL_PARTICIPANT_RUNNER_OPTIONS_MIGRATION_VERSION,
    run: applyEvalParticipantRunnerOptionsMigration,
  },
  { version: ISSUE_SCRIPTS_MIGRATION_VERSION, run: applyIssueScriptsMigration },
  {
    version: ISSUE_SCRIPTS_SETTLEMENT_MIGRATION_VERSION,
    run: applyIssueScriptsSettlementMigration,
  },
  { version: ARCHIVE_MIGRATION_VERSION, run: applyArchiveMigration },
  {
    version: ARCHIVE_ORPHAN_EVAL_THREADS_MIGRATION_VERSION,
    run: applyArchiveOrphanEvalThreadsMigration,
  },
  {
    version: WORKFLOWS_MIGRATION_VERSION,
    run: applyWorkflowsMigration,
  },
  {
    version: WORKFLOW_STEPS_PENDING_IDEMPOTENCY_MIGRATION_VERSION,
    run: applyWorkflowStepsPendingIdempotencyMigration,
  },
  { version: sa.SIDEBAR_ARCHIVE_MIGRATION_VERSION, run: sa.applySidebarArchiveMigration },
  { version: prompts.PROMPTS_MIGRATION_VERSION, run: prompts.applyPromptsMigration },
  { version: MEMORY_PROMOTED_MIGRATION_VERSION, run: applyMemoryPromotedMigration },
  { version: MEMORY_PROMOTED_BACKFILL_VERSION, run: applyMemoryPromotedBackfill },
  { version: '0097_memory_triage_rubric_reset', run: applyMemoryTriageRubricReset },
  { version: FEEDS_MIGRATION_VERSION, run: applyFeedsMigration },
  { version: prefs.FEEDS_USER_PREFS_MIGRATION_VERSION, run: prefs.applyFeedsUserPrefsMigration },
  { version: tmr.THREAD_MESSAGE_RATINGS_VERSION, run: tmr.applyThreadMessageRatingsMigration },
  { version: FEEDS_ARCHIVE_MIGRATION_VERSION, run: applyFeedsArchiveMigration },
  {
    version: pui.PARTIAL_UNIQUE_INDEXES_MIGRATION_VERSION,
    run: pui.applyPartialUniqueIndexesMigration,
  },
  {
    version: THREAD_SEARCH_FTS_MIGRATION_VERSION,
    run: applyThreadSearchFtsMigration,
  },
  { version: prompts.PROMPT_SKILLS_MIGRATION_VERSION, run: prompts.applyPromptSkillsMigration },
  {
    version: ISSUE_SEARCH_FTS_MIGRATION_VERSION,
    run: applyIssueSearchFtsMigration,
  },
];
export const ORG_SQLITE_MIGRATION_VERSIONS: readonly string[] = ORG_SQLITE_MIGRATIONS.map(
  (migration) => migration.version,
);
