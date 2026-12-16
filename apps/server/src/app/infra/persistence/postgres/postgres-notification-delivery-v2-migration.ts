import type { PostgresMigration } from './postgres-migration-runner.ts';

export const ORG_NOTIFICATION_DELIVERY_V2_MIGRATION: PostgresMigration = {
  version: '0082_notification_delivery_v2',
  statements: [
    `ALTER TABLE push_subscriptions ADD COLUMN IF NOT EXISTS rotate_token_hash text`,
    `CREATE UNIQUE INDEX IF NOT EXISTS push_subscriptions_org_rotate_token_unique
  ON push_subscriptions(org_id, rotate_token_hash) WHERE rotate_token_hash IS NOT NULL`,
    `ALTER TABLE notification_delivery_queue ADD COLUMN IF NOT EXISTS delivery_key text`,
    `UPDATE notification_delivery_queue
  SET delivery_key = 'notification:' || notification_id
  WHERE delivery_key IS NULL`,
    `ALTER TABLE notification_delivery_queue ALTER COLUMN delivery_key SET NOT NULL`,
    `ALTER TABLE notification_delivery_queue ALTER COLUMN notification_id DROP NOT NULL`,
    `DROP INDEX IF EXISTS notification_delivery_queue_dedupe`,
    `CREATE UNIQUE INDEX IF NOT EXISTS notification_delivery_queue_dedupe
  ON notification_delivery_queue(org_id, delivery_key, actor_id, channel)`,
    `UPDATE notification_preferences
  SET enabled_kinds_json = (enabled_kinds_json::jsonb || '["approval"]'::jsonb)::text
  WHERE channel = 'web-push'
    AND jsonb_typeof(enabled_kinds_json::jsonb) = 'array'
    AND jsonb_array_length(enabled_kinds_json::jsonb) > 0
    AND NOT (enabled_kinds_json::jsonb ? 'approval')`,
  ],
};
