import { definePack } from '../../domain/pack.ts';
import type { ManagerObservationPort } from '../../ports/manager-observation.ts';
import { createManagerTools } from './create-manager-tools.ts';
export interface ManagerCapabilityPorts {
  observation: ManagerObservationPort;
}
export const managerCapability = definePack<ManagerCapabilityPorts, Record<string, unknown>>({
  name: 'manager',
  version: '1.0.0',
  description: 'Manager observation: manager_pulse / usage_report / issue_export',
  icon: 'manager',
  meta: {
    tools: [
      {
        name: 'manager_pulse',
        description:
          'Read-only org snapshot: agents with today spend vs daily budget, failed threads, pending approvals, open issues and total spend today. Start here for any "how is the org doing" question.',
      },
      {
        name: 'usage_report',
        description:
          'Token and cost usage aggregated by day or by agent (groupBy day|agent) over an optional from/to window, or grouped per issue (groupBy issue) or per run (groupBy run: statusKey, nodeId, outcome, stopReason). Rows carry input/output tokens, cost in USD and run count.',
      },
      {
        name: 'issue_export',
        description:
          'Export issue chains for one board over a required from/to window with fireTrail, comments, attachments, runs (outcome, stopReason, per-run cost) and issue cost. Mandatory pagination (limit 50, max 200).',
      },
    ],
    skills: [],
    hasSettings: false,
  },
  create: (ctx) => ({
    tools: createManagerTools({
      observation: ctx.ports.observation,
      resolveScope: () => ctx.scope,
    }),
  }),
});
