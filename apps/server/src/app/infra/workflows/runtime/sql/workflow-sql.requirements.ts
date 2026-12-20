/**
 * Persistence requirements for swapping the in-memory workflow runtime repositories
 * for SQLite/Postgres adapters once the G2 tables (Workflow.plan.md §5.2) exist.
 *
 * The runtime ports in domain/workflow/run map to the following tables/columns:
 *
 * workflow_runs: id, org_id, definition_id, version_id, current_amendment_id,
 *   origin, origin_ref_json, initiator_json, status, outcome, inputs_json,
 *   outputs_json, verdict, budget_json, usage_json, parent_run_id, parent_step_path,
 *   idempotency_key, lease_owner, lease_expires_at, lease_epoch, stop_reason,
 *   error_code, error_json, waiting_reason, created_at, started_at, settled_at
 *   - unique (org_id, idempotency_key) where idempotency_key is not null
 *   - indexes on (org_id, status), (org_id, definition_id, created_at, id),
 *     (org_id, parent_run_id)
 *
 * workflow_steps: id, run_id, path_key, node_id, node_type, status, current_attempt,
 *   input_hash, input_json, output_json, artifact_refs_json, error_json,
 *   started_at, settled_at, pending_idempotency_key (additive column needed by
 *   WorkflowStepRepositoryPort; or store it in input_json envelope).
 *   - unique (run_id, path_key)
 *
 * workflow_step_attempts: id, step_id, attempt, status, error_json, stall_reason,
 *   child_run_id, child_thread_id, child_workflow_run_id, script_run_id,
 *   human_task_id, idempotency_key, cost_usd, tokens, cache_read_tokens,
 *   cache_write_tokens, started_at, settled_at, duration_ms
 *   - unique (step_id, attempt)
 *
 * workflow_run_amendments: id, run_id, base_version_id, previous_amendment_id,
 *   derived_spec_json, patch_json, created_by_json, reason, created_at (immutable)
 * workflow_human_tasks: id, org_id, run_id, step_id, path_key, kind, schema_json,
 *   payload_json, assignee_json, status, response_json, responded_by_json,
 *   deadline_at, created_at, answered_at
 *   - indexes on (org_id, status), (run_id, step_id)
 * workflow_artifacts: id, org_id, run_id, step_id, path_key, name, storage_ref,
 *   bytes, content_type, retention, created_at
 * workflow_events: id, run_id, seq, type, payload_json, created_at
 *   - unique (run_id, seq), append-only
 */

export const WORKFLOW_SQL_REQUIREMENTS = {
  /** Atomic lease claim: only expired/free leases and non-terminal runs can be claimed. */
  claimLease: `UPDATE workflow_runs
    SET lease_owner = :owner, lease_expires_at = :expiresAt, lease_epoch = lease_epoch + 1
    WHERE id = :runId AND org_id = :orgId
      AND status NOT IN ('completed', 'failed', 'cancelled', 'timeout')
      AND (lease_owner IS NULL OR lease_expires_at IS NULL OR lease_expires_at <= :now)
      AND (:expectedEpoch IS NULL OR lease_epoch = :expectedEpoch)
    RETURNING lease_epoch`,
  renewLease: `UPDATE workflow_runs SET lease_expires_at = :expiresAt
    WHERE id = :runId AND org_id = :orgId AND lease_owner = :owner AND lease_epoch = :epoch`,
  releaseLease: `UPDATE workflow_runs SET lease_owner = NULL, lease_expires_at = NULL
    WHERE id = :runId AND org_id = :orgId AND lease_owner = :owner AND lease_epoch = :epoch`,
  leasedUpdate: `UPDATE workflow_runs SET <patch columns>
    WHERE id = :runId AND org_id = :orgId AND lease_owner = :owner AND lease_epoch = :epoch`,
  appendEvent: `INSERT INTO workflow_events (id, run_id, seq, type, payload_json, created_at)
    SELECT :id, :runId, COALESCE(MAX(seq), 0) + 1, :type, :payloadJson, :createdAt
    FROM workflow_events WHERE run_id = :runId`,
  answerHumanTask: `UPDATE workflow_human_tasks
    SET status = 'answered', response_json = :response, responded_by_json = :respondedBy,
        answered_at = :answeredAt
    WHERE id = :taskId AND org_id = :orgId AND status = 'pending'`,
  countActiveAgentAttempts: `SELECT COUNT(*) AS count
    FROM workflow_step_attempts a
    JOIN workflow_steps s ON s.id = a.step_id
    JOIN workflow_runs r ON r.id = s.run_id
    WHERE r.org_id = :orgId AND s.node_type = 'agent' AND a.status = 'running'
      AND r.status NOT IN ('completed', 'failed', 'cancelled', 'timeout')`,
  listRecoverable: `SELECT * FROM workflow_runs
    WHERE org_id = :orgId
      AND status IN ('queued', 'running', 'waiting', 'waiting_capacity', 'paused')
    ORDER BY created_at ASC LIMIT :limit`,
} as const;

/** Columns added to the §5.2 sketch that the runtime ports rely on. */
export const WORKFLOW_SQL_ADDITIVE_COLUMNS = {
  workflow_runs: ['usage_json', 'waiting_reason'],
  workflow_steps: ['error_json', 'pending_idempotency_key'],
  workflow_human_tasks: ['path_key'],
  workflow_events: ['created_at'],
} as const;
