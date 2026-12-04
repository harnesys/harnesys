import { TeamBootstrapBodySchema } from '@harnesys/contracts';
import { z } from 'zod';
import type { JsonSchema } from '../../domain/json-schema.ts';
import { type ToolDefinition, tool } from '../../ports/tools.ts';
import {
  type CreateOrgAdminToolsParams,
  issuesOf,
  ORG_ADMIN_GROUP,
  ROOT_TRUST,
  runGuard,
} from './shared.ts';

const INPUT_SCHEMA = z.toJSONSchema(TeamBootstrapBodySchema, { io: 'input' }) as JsonSchema;

export function createOrgTeamTools(deps: CreateOrgAdminToolsParams): ToolDefinition[] {
  return [
    tool('org_team_bootstrap', {
      group: ORG_ADMIN_GROUP,
      description: `${ROOT_TRUST} Bootstrap a whole org team in one idempotent call: up to 20 units, 20 agents, one board with 2-20 statuses and up to 50 rules, and up to 10 unit-scoped escalation policies with 1-10 steps each. Units are created parent-first; every unit reference is either { kind: "new", key } or { kind: "existing", departmentId }. Agents may use an agent preset or explicit name/role/instructions, require an existing modelId, and can set ownerActorId, one unit membership with unitRole and isPrimary, sharedSourceIds/sourceLevels, an explicit tools allowlist, packs, budget, graph, permissions and color. Board rule assign_role and assign_agent roleKey values reference agent keys from this same call. Policies are unit-scoped only; org policies are refused, create those separately. Reuse the same idempotencyKey (8-128 characters) to replay the stored result without duplicate writes. Duplicate or unknown unit, agent or policy keys, unknown parents, owners, sources or models are refused before any write, and the whole call is one transaction, so a failure leaves nothing behind. This tool does not send approvals, invitations or credentials, and does not install integrations. Returns units, agents with actorId, board, policies, warnings, teamName and mode applied|replayed.`,
      operations: ['write'],
      sideEffect: 'write',
      input: INPUT_SCHEMA,
      execute: async (raw) =>
        runGuard(async () => {
          const parsed = TeamBootstrapBodySchema.safeParse(raw ?? {});
          if (!parsed.success) {
            return { error: issuesOf(parsed.error) };
          }
          return await deps.admin.teamBootstrap(deps.resolveScope(), parsed.data);
        }),
    }),
  ];
}
