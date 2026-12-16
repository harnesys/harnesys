import type { Database } from 'bun:sqlite';
import type { UserActorSeed } from '../identity-sqlite/identity-user-actor-seed.ts';
import { insertUserActorSeeds } from './org-actor-seed.ts';
import { orgMigrationApplied, runOrgMigration } from './org-migration-runner.ts';
import {
  ACTOR_LAST_SEEN_MIGRATION_VERSION,
  applyActorLastSeenMigration,
} from './org-migrations.actor-last-seen.ts';
import {
  AGENT_OWNERSHIP_MIGRATION_VERSION,
  applyAgentOwnershipMigration,
} from './org-migrations.agent-ownership.ts';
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
  applyIssueStartDateMigration,
  ISSUE_START_DATE_MIGRATION_VERSION,
} from './org-migrations.issue-start-date.ts';
import {
  applyIssueVerdictMigration,
  ISSUE_VERDICT_MIGRATION_VERSION,
} from './org-migrations.issue-verdict.ts';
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
import {
  applyProviderRateLimitsMigration,
  PROVIDER_RATE_LIMITS_MIGRATION_VERSION,
} from './org-migrations.provider-rate-limits.ts';
import {
  applyRuleTargetsMigration,
  RULE_TARGETS_MIGRATION_VERSION,
} from './org-migrations.rules.ts';
import {
  applyRunConcurrencyMigration,
  RUN_CONCURRENCY_MIGRATION_VERSION,
} from './org-migrations.run-concurrency.ts';
import {
  applyRunThreadLocatorsMigration,
  RUN_THREAD_LOCATORS_MIGRATION_VERSION,
} from './org-migrations.run-locators.ts';
import {
  applyRunStartedAtMigration,
  RUN_STARTED_AT_MIGRATION_VERSION,
} from './org-migrations.run-started-at.ts';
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
import {
  applyThreadOriginMigration,
  THREAD_ORIGIN_MIGRATION_VERSION,
} from './org-migrations.thread-origin.ts';
import {
  applyThreadsMigration,
  prepareThreadsMigration,
  THREADS_MIGRATION_VERSION,
} from './org-migrations.threads.ts';
import { applyActorsMigration } from './org-sql-actors.ts';

const ACTORS_MIGRATION_VERSION = '0042_actors';

interface OrgMigrationContext {
  orgId: string;
  userActorSeeds: readonly UserActorSeed[];
}

interface OrgSqliteMigration {
  version: string;
  run: (sqlite: Database, context: OrgMigrationContext) => void;
  prepare?: (sqlite: Database, orgId: string) => void;
  destructive?: boolean;
}

const ORG_SQLITE_MIGRATIONS: readonly OrgSqliteMigration[] = [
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
    run: (sqlite) => {
      applyStructureMigration(sqlite);
    },
  },
  {
    version: NOTIFICATIONS_MIGRATION_VERSION,
    run: (sqlite) => {
      applyNotificationsMigration(sqlite);
    },
  },
  {
    version: ASSIGNMENTS_MIGRATION_VERSION,
    destructive: true,
    prepare: prepareAssignmentsMigration,
    run: (sqlite) => {
      applyAssignmentsMigration(sqlite);
    },
  },
  {
    version: ESCALATIONS_MIGRATION_VERSION,
    run: (sqlite) => {
      applyEscalationsMigration(sqlite);
    },
  },
  {
    version: RULE_TARGETS_MIGRATION_VERSION,
    run: (sqlite) => {
      applyRuleTargetsMigration(sqlite);
    },
  },
  {
    version: THREADS_MIGRATION_VERSION,
    destructive: true,
    prepare: prepareThreadsMigration,
    run: (sqlite) => {
      applyThreadsMigration(sqlite);
    },
  },
  {
    version: ESCALATION_SEED_STATE_MIGRATION_VERSION,
    run: (sqlite) => {
      applyEscalationSeedStateMigration(sqlite);
    },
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
    run: (sqlite) => {
      applyAgentOwnershipMigration(sqlite);
    },
  },
  {
    version: GRAPH_MODELS_MIGRATION_VERSION,
    run: (sqlite) => {
      applyGraphModelsMigration(sqlite);
    },
  },
  {
    version: THREAD_ISSUE_TITLES_MIGRATION_VERSION,
    run: (sqlite) => {
      applyThreadIssueTitlesMigration(sqlite);
    },
  },
  {
    version: THREAD_KINDS_MIGRATION_VERSION,
    run: (sqlite) => {
      applyThreadKindsMigration(sqlite);
    },
  },
  {
    version: THREAD_ORIGIN_MIGRATION_VERSION,
    run: (sqlite) => {
      applyThreadOriginMigration(sqlite);
    },
  },
  {
    version: RUN_THREAD_LOCATORS_MIGRATION_VERSION,
    run: (sqlite) => {
      applyRunThreadLocatorsMigration(sqlite);
    },
  },
  {
    version: DROP_DELTA_EVENTS_MIGRATION_VERSION,
    run: (sqlite) => {
      applyDropDeltaEventsMigration(sqlite);
    },
  },
  {
    version: ACTOR_LAST_SEEN_MIGRATION_VERSION,
    run: (sqlite) => {
      applyActorLastSeenMigration(sqlite);
    },
  },
  {
    version: ISSUE_RELIABILITY_MIGRATION_VERSION,
    run: (sqlite) => {
      applyIssueReliabilityMigration(sqlite);
    },
  },
  {
    version: ISSUE_START_DATE_MIGRATION_VERSION,
    run: (sqlite) => {
      applyIssueStartDateMigration(sqlite);
    },
  },
  {
    version: ISSUE_HIERARCHY_TYPES_MIGRATION_VERSION,
    destructive: true,
    prepare: prepareIssueHierarchyTypesMigration,
    run: (sqlite) => {
      applyIssueHierarchyTypesMigration(sqlite);
    },
  },
  {
    version: ISSUE_VERDICT_MIGRATION_VERSION,
    run: (sqlite) => {
      applyIssueVerdictMigration(sqlite);
    },
  },
  {
    version: RUN_CONCURRENCY_MIGRATION_VERSION,
    run: (sqlite) => {
      applyRunConcurrencyMigration(sqlite);
    },
  },
  {
    version: MODEL_CONCURRENCY_MIGRATION_VERSION,
    run: (sqlite, { orgId }) => {
      applyModelConcurrencyMigration(sqlite, orgId);
    },
  },
  {
    version: MODEL_CONCURRENCY_OWNER_MIGRATION_VERSION,
    run: (sqlite) => {
      applyModelConcurrencyOwnerMigration(sqlite);
    },
  },
  {
    version: RUN_STARTED_AT_MIGRATION_VERSION,
    run: (sqlite) => {
      applyRunStartedAtMigration(sqlite);
    },
  },
  {
    version: ISSUE_EXECUTION_UNIQUE_MIGRATION_VERSION,
    run: (sqlite) => {
      applyIssueExecutionUniqueMigration(sqlite);
    },
  },
  {
    version: PROVIDER_RATE_LIMITS_MIGRATION_VERSION,
    run: (sqlite) => {
      applyProviderRateLimitsMigration(sqlite);
    },
  },
  { version: NOTIFICATION_DELIVERY_MIGRATION_VERSION, run: applyNotificationDeliveryMigration },
  {
    version: NOTIFICATION_DELIVERY_V2_MIGRATION_VERSION,
    run: applyNotificationDeliveryV2Migration,
  },
];

export const ORG_SQLITE_MIGRATION_VERSIONS: readonly string[] = ORG_SQLITE_MIGRATIONS.map(
  (migration) => migration.version,
);

export function runOrgMigrations(
  sqlite: Database,
  orgId: string,
  userActorSeeds: readonly UserActorSeed[] = [],
): void {
  for (const migration of ORG_SQLITE_MIGRATIONS) {
    const applied = orgMigrationApplied(sqlite, migration.version);
    if (!applied) {
      migration.prepare?.(sqlite, orgId);
    }
    const needsUserActorSeed =
      migration.version > ACTORS_MIGRATION_VERSION && !applied && userActorSeeds.length > 0;
    runOrgMigration(
      {
        sqlite,
        orgId,
        version: migration.version,
        knownVersions: ORG_SQLITE_MIGRATION_VERSIONS,
        ...(migration.destructive === true ? { destructive: true } : {}),
        ...(needsUserActorSeed
          ? { seed: () => insertUserActorSeeds(sqlite, orgId, userActorSeeds) }
          : {}),
      },
      () => migration.run(sqlite, { orgId, userActorSeeds }),
    );
  }
}
