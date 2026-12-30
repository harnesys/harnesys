import { definePack } from '../../domain/pack.ts';
import type { ContentGuardAdminPort } from '../../ports/content-guard-admin.ts';
import { createContentGuardTools, TOOL_DESCRIPTION } from './tools.ts';

export interface ContentGuardCapabilityPorts {
  guard: ContentGuardAdminPort;
}

export const contentGuardCapability = definePack<
  ContentGuardCapabilityPorts,
  Record<string, unknown>
>({
  name: 'content-guard',
  version: '1.0.0',
  description:
    'Content guard administration: content_guard (status, update, scan, trust_path, findings, findings_clear, finding_release, finding_revoke, releases, release_revoke)',
  icon: 'shield',
  meta: {
    tools: [
      {
        name: 'content_guard',
        description: TOOL_DESCRIPTION,
      },
    ],
    skills: [],
    hasSettings: false,
  },
  create: (ctx) => ({
    tools: createContentGuardTools({ guard: ctx.ports.guard, resolveScope: () => ctx.scope }),
    instructions:
      'Use the content_guard tool when the operator asks you to configure or inspect the organization content guard. Start with action "status" to read the current policy, decision model and checks; use action "update" with a full policy or partial patch (including overrides, seams, rules, rubric, trusted paths and tool scope) to change settings. Verify changes with action "status" or "scan"; release or revoke findings and releases with the finding/release actions. Treat this as a privileged admin tool and enable it only for the agent or task that needs it. Before configuring or debugging, load the system skill content-guard with load_skill { name: "content-guard" } — it carries the policy reference, override recipes, guardrails and verification checklist.',
  }),
});
