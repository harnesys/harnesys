import { type ToolDefinition, tool } from '../../ports/tools.ts';
import { type CreateOrgAdminToolsParams, ORG_ADMIN_GROUP, ROOT_TRUST, runGuard } from './shared.ts';
import {
  COMPACT_TEAM_BOOTSTRAP_INPUT_SCHEMA,
  parseTeamBootstrapInput,
} from './team-bootstrap-input.ts';

export function createOrgTeamTools(deps: CreateOrgAdminToolsParams): ToolDefinition[] {
  return [
    tool('org_team_bootstrap', {
      group: ORG_ADMIN_GROUP,
      description: `${ROOT_TRUST} Bootstrap an org team in one idempotent transaction: up to 20 units, 20 agents, one board (2-20 statuses, 50 rules) and 10 escalation policies (unit-scoped only; org policies refused). Units are created parent-first. Agents take presetId or name/role/instructions; rule assign_role/assign_agent roleKeys reference agent keys. Same idempotencyKey (8-128 characters) replays the stored result without duplicate writes; duplicate/unknown keys, parents, owners, sources or presets fail before any write, leaving nothing behind. It does not send approvals, invitations or credentials or install integrations. Returns units, agents with actorId, board, policies, warnings, teamName, mode applied|replayed. Shapes and recipe: load_skill org-admin (references/team-bootstrap.md).`,
      operations: ['write'],
      sideEffect: 'write',
      input: COMPACT_TEAM_BOOTSTRAP_INPUT_SCHEMA,
      execute: async (raw) =>
        runGuard(async () => {
          const parsed = parseTeamBootstrapInput(raw);
          if (!parsed.ok) {
            return { error: parsed.error };
          }
          return await deps.admin.teamBootstrap(deps.resolveScope(), parsed.body);
        }),
    }),
  ];
}
