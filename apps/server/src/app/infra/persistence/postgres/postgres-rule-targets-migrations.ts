import { SEED_USER_ACTORS_SQL } from './postgres-actors-migrations.ts';
import type { PostgresMigration } from './postgres-migration-runner.ts';

const RULE_TARGETS_MIGRATION: PostgresMigration = {
  version: '0047_rule_targets',
  statements: [
    SEED_USER_ACTORS_SQL,
    `UPDATE board_rules r
SET actions = rewritten.actions::text,
    enabled = CASE WHEN rewritten.actions = '[]'::jsonb THEN 0 ELSE r.enabled END
FROM (
  SELECT b.org_id,
         b.id,
         COALESCE(
           jsonb_agg(mapped.rewritten_action ORDER BY elements.ord)
             FILTER (WHERE mapped.rewritten_action IS NOT NULL),
           '[]'::jsonb
         ) AS actions
  FROM board_rules b
  CROSS JOIN LATERAL jsonb_array_elements(b.actions::jsonb)
    WITH ORDINALITY AS elements(element, ord)
  LEFT JOIN actors a
    ON a.org_id = b.org_id
   AND a.kind = 'agent'
   AND a.ref_id = elements.element->>'agentId'
  CROSS JOIN LATERAL (
    SELECT CASE
      WHEN elements.element->>'type' = 'assign_agent' THEN
        CASE
          WHEN a.id IS NULL THEN NULL
          ELSE jsonb_strip_nulls(
            jsonb_build_object(
              'type', 'assign',
              'target', jsonb_build_object('kind', 'actor', 'actorId', a.id),
              'executionProfileId', elements.element->'executionProfileId'
            )
          )
        END
      WHEN elements.element->>'type' = 'notify_owner' THEN
        jsonb_build_object(
          'type', 'notify',
          'targets', jsonb_build_array(
            jsonb_build_object('targetKind', 'org-role', 'role', 'owner')
          ),
          'text', COALESCE(elements.element->>'text', 'Rule notification')
        )
      ELSE elements.element
    END AS rewritten_action
  ) mapped
  GROUP BY b.org_id, b.id
) rewritten
WHERE r.org_id = rewritten.org_id
  AND r.id = rewritten.id
  AND (r.actions LIKE '%assign_agent%' OR r.actions LIKE '%notify_owner%')`,
    `UPDATE board_rules r
SET created_by_actor_id = a.id
FROM actors a
WHERE a.org_id = r.org_id
  AND a.kind = 'user'
  AND a.ref_id = r.created_by_user_id
  AND r.created_by_user_id IS NOT NULL
  AND r.created_by_actor_id IS NULL`,
  ],
};

export const ORG_RULE_TARGETS_MIGRATIONS: readonly PostgresMigration[] = [RULE_TARGETS_MIGRATION];
