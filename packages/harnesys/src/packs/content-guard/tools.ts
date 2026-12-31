// biome-ignore-all lint/complexity/noExcessiveCognitiveComplexity: content guard action router
import {
  applyGuardPolicyUpdatePatch,
  GUARD_SEAMS,
  type GuardFindingsQuery,
  GuardFindingsQuerySchema,
  GuardPolicyUpdatePatchSchema,
  GuardScanBodySchema,
  GuardScopeContextSchema,
  UpdateContentGuardBodySchema,
} from '@harnesys/contracts';
import type { JsonSchema } from '../../domain/json-schema.ts';
import type { CapabilityScope } from '../../domain/pack.ts';
import type { ContentGuardAdminPort } from '../../ports/content-guard-admin.ts';
import { type SideEffect, type ToolDefinition, tool } from '../../ports/tools.ts';
import { runGuard } from '../issues/run-guard.ts';

export const CONTENT_GUARD_TOOL_ACTIONS = [
  'status',
  'update',
  'scan',
  'trust_path',
  'findings',
  'findings_clear',
  'finding_release',
  'finding_revoke',
  'releases',
  'release_revoke',
] as const;
export type ContentGuardToolAction = (typeof CONTENT_GUARD_TOOL_ACTIONS)[number];

const READ_ACTIONS: readonly ContentGuardToolAction[] = ['status', 'scan', 'findings', 'releases'];

export const TOOL_DESCRIPTION =
  'Configure and operate the organization content guard with full settings access: status, update, scan, trust_path, findings, findings_clear, finding_release, finding_revoke, releases, release_revoke. ' +
  'Read actions: status, scan, findings, releases. Write actions: update, trust_path, finding_release, finding_revoke, release_revoke. Destructive: findings_clear (requires confirm=true). ' +
  'Use action "status" first to read the current policy and schema shape; action "update" accepts either a full policy or a partial patch merged over the current policy. ' +
  'Scoped overrides live in policy.overrides: [{ id, target: { kind: "agent"|"trigger"|"thread", agentId?|triggerId?|threadId? }, patch: { enabled?, mode?, seams?, onHit?, tools?, trustedPaths?, threshold?, ... } }]. ' +
  'After a change, call status again to verify, and use scan to preview detection without changing content. ' +
  'This pack is a privileged administration surface; enable it only for the agent or task that needs it. Load the system skill content-guard before configuring or debugging: load_skill { name: "content-guard" }.';

const INPUT: JsonSchema = {
  type: 'object',
  properties: {
    action: {
      type: 'string',
      enum: [...CONTENT_GUARD_TOOL_ACTIONS],
      description: TOOL_DESCRIPTION,
    },
    policy: {
      type: 'object',
      description:
        'Full GuardPolicy for action update (read one with action status first). Include enabled, mode, seams, threshold, charsPerScan, batchesPerRun, batchesPerDay, usdPerDay, heuristics, sampleEveryN, tools, trustedPaths, signalFloors, onHit, rules, rubric, retentionDays, releaseDays, decisionTimeoutMs, verdictCacheHours, excerptChars, overrides.',
    },
    patch: {
      type: 'object',
      description:
        'Partial policy patch for action update, merged over the current policy. Same field names as policy; nested seams merge, tools/trustedPaths/signalFloors/overrides replace. Use this for quick edits instead of sending the full policy.',
    },
    path: {
      type: 'string',
      minLength: 1,
      maxLength: 1000,
      description: 'Folder or URL prefix for action trust_path.',
    },
    text: {
      type: 'string',
      minLength: 1,
      maxLength: 40000,
      description: 'Text to preview-scan for action scan.',
    },
    tool: {
      type: 'string',
      minLength: 1,
      maxLength: 120,
      description: 'Optional tool name for action scan (policies tools scope).',
    },
    target: {
      type: 'string',
      minLength: 1,
      maxLength: 2000,
      description: 'Optional target path or URL for action scan (trusted paths).',
    },
    scope: {
      type: 'object',
      description:
        'Optional scope for action scan: { agentId?, triggerId?, threadId? } selects matching scoped overrides when the organization policy is off. Omit to use the caller agent/thread/trigger scope.',
      properties: {
        agentId: { type: 'string', minLength: 1 },
        triggerId: { type: 'string', minLength: 1 },
        threadId: { type: 'string', minLength: 1 },
      },
      additionalProperties: false,
    },
    seam: {
      type: 'string',
      enum: [...GUARD_SEAMS],
      description: 'Optional findings filter for action findings.',
    },
    findingAction: {
      type: 'string',
      enum: ['pass', 'tag', 'quarantine', 'block', 'skipped'],
      description: 'Optional findings filter by action for action findings.',
    },
    label: {
      type: 'string',
      enum: ['none', 'injection_attempt', 'policy_violation', 'credential_leak'],
      description: 'Optional findings filter by verdict label.',
    },
    limit: {
      type: 'integer',
      minimum: 1,
      maximum: 200,
      description: 'Findings page size, 1..200 (default 50).',
    },
    findingId: {
      type: 'string',
      minLength: 1,
      description: 'Finding id for finding_release or finding_revoke.',
    },
    contentHash: {
      type: 'string',
      minLength: 1,
      description: 'Content hash for release_revoke.',
    },
    confirm: {
      type: 'boolean',
      description: 'Must be true for destructive action findings_clear.',
    },
  },
  required: ['action'],
  additionalProperties: false,
};

function isAction(value: unknown): value is ContentGuardToolAction {
  return (
    typeof value === 'string' && (CONTENT_GUARD_TOOL_ACTIONS as readonly string[]).includes(value)
  );
}

function sideEffectForAction(action: unknown): SideEffect {
  if (isAction(action) && READ_ACTIONS.includes(action)) {
    return 'read';
  }
  return action === 'findings_clear' ? 'destructive' : 'write';
}

function issuesOf(error: { issues: Array<{ path: PropertyKey[]; message: string }> }): string {
  return error.issues
    .map((issue) =>
      issue.path.length > 0
        ? `${issue.path.map(String).join('.')}: ${issue.message}`
        : issue.message,
    )
    .join('; ');
}

function fieldOf(input: Record<string, unknown>, key: string): unknown {
  return input[key];
}

function stringField(input: Record<string, unknown>, key: string, action: string): string {
  const value = fieldOf(input, key);
  if (typeof value !== 'string' || value.trim() === '') {
    throw new Error(`content_guard action "${action}" requires ${key}`);
  }
  return value;
}

export interface ContentGuardToolsDeps {
  guard: ContentGuardAdminPort;
  resolveScope: () => CapabilityScope;
}

export function createContentGuardTools(deps: ContentGuardToolsDeps): ToolDefinition[] {
  return [
    tool('content_guard', {
      group: 'content-guard',
      description: TOOL_DESCRIPTION,
      input: INPUT,
      sideEffect: 'write',
      sideEffectFor: (raw) =>
        sideEffectForAction((raw as { action?: unknown } | undefined)?.action),
      operationsFor: (raw) => {
        const action = (raw as { action?: unknown } | undefined)?.action;
        if (isAction(action) && READ_ACTIONS.includes(action)) {
          return ['read'];
        }
        return ['write'];
      },
      execute: (raw) =>
        runGuard(async () => {
          const input = (raw ?? {}) as Record<string, unknown>;
          const action = input.action;
          if (!isAction(action)) {
            throw new Error(
              `unknown action: ${JSON.stringify(action)}; valid actions: ${CONTENT_GUARD_TOOL_ACTIONS.join(', ')}`,
            );
          }
          const scope = deps.resolveScope();
          const orgId = scope.orgId;
          switch (action) {
            case 'status':
              return await deps.guard.status(orgId);
            case 'update': {
              const policyInput = fieldOf(input, 'policy');
              const patchInput = fieldOf(input, 'patch');
              if (policyInput !== undefined && patchInput !== undefined) {
                throw new Error('content_guard action "update" accepts policy or patch, not both');
              }
              if (policyInput === undefined && patchInput === undefined) {
                throw new Error('content_guard action "update" requires policy or patch');
              }
              if (policyInput !== undefined) {
                const parsed = UpdateContentGuardBodySchema.safeParse(policyInput);
                if (!parsed.success) {
                  return { error: `invalid policy: ${issuesOf(parsed.error)}` };
                }
                return await deps.guard.update(orgId, parsed.data);
              }
              const parsedPatch = GuardPolicyUpdatePatchSchema.safeParse(patchInput);
              if (!parsedPatch.success) {
                return { error: `invalid patch: ${issuesOf(parsedPatch.error)}` };
              }
              const current = await deps.guard.status(orgId);
              const merged = applyGuardPolicyUpdatePatch(current.policy, parsedPatch.data);
              const parsed = UpdateContentGuardBodySchema.safeParse(merged);
              if (!parsed.success) {
                return { error: `invalid policy after patch: ${issuesOf(parsed.error)}` };
              }
              return await deps.guard.update(orgId, parsed.data);
            }
            case 'scan': {
              const parsed = GuardScanBodySchema.safeParse({
                text: fieldOf(input, 'text'),
                ...(fieldOf(input, 'tool') === undefined ? {} : { tool: fieldOf(input, 'tool') }),
                ...(fieldOf(input, 'target') === undefined
                  ? {}
                  : { target: fieldOf(input, 'target') }),
              });
              if (!parsed.success) {
                return { error: `invalid scan input: ${issuesOf(parsed.error)}` };
              }
              const explicitScope = fieldOf(input, 'scope');
              let scanScope = {
                ...(scope.agentId && scope.agentId !== '_' ? { agentId: scope.agentId } : {}),
                ...(scope.threadId && scope.threadId !== '_' ? { threadId: scope.threadId } : {}),
                ...(scope.triggerId ? { triggerId: scope.triggerId } : {}),
              };
              if (explicitScope !== undefined) {
                const scopeParsed = GuardScopeContextSchema.safeParse(explicitScope);
                if (!scopeParsed.success) {
                  return { error: `invalid scan scope: ${issuesOf(scopeParsed.error)}` };
                }
                scanScope = scopeParsed.data;
              }
              return await deps.guard.scan(orgId, parsed.data, scanScope);
            }
            case 'trust_path':
              return await deps.guard.trustPath(orgId, stringField(input, 'path', action));
            case 'findings': {
              const queryInput: Record<string, unknown> = {};
              for (const key of ['seam', 'findingAction', 'label', 'limit'] as const) {
                const value = fieldOf(input, key);
                if (value === undefined) {
                  continue;
                }
                if (key === 'findingAction') {
                  queryInput.action = value;
                } else {
                  queryInput[key] = value;
                }
              }
              const parsed = GuardFindingsQuerySchema.safeParse(queryInput);
              if (!parsed.success) {
                return { error: `invalid findings filter: ${issuesOf(parsed.error)}` };
              }
              return await deps.guard.listFindings(orgId, parsed.data as GuardFindingsQuery);
            }
            case 'findings_clear':
              if (input.confirm !== true) {
                throw new Error(
                  'content_guard action "findings_clear" is destructive: pass confirm=true to clear every finding for the organization',
                );
              }
              return await deps.guard.clearFindings(orgId);
            case 'finding_release': {
              const findingId = stringField(input, 'findingId', action);
              return await deps.guard.releaseFinding({
                orgId,
                findingId,
                ...(scope.agentId ? { releasedBy: `agent:${scope.agentId}` } : {}),
              });
            }
            case 'finding_revoke':
              return await deps.guard.revokeFinding(orgId, stringField(input, 'findingId', action));
            case 'releases':
              return await deps.guard.listReleases(orgId);
            case 'release_revoke':
              return await deps.guard.revokeRelease(
                orgId,
                stringField(input, 'contentHash', action),
              );
          }
        }),
    }),
  ];
}
