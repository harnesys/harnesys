import { definePack } from '../../domain/pack.ts';
import type { EvalLabToolsPort } from '../../ports/eval-lab-tools.ts';
import type { ManagerObservationPort } from '../../ports/manager-observation.ts';
import { createManagerTools } from './create-manager-tools.ts';
import { EVAL_LAB_TOOL_DESCRIPTIONS } from './eval-lab-tool-descriptions.ts';
export interface ManagerCapabilityPorts {
  observation: ManagerObservationPort;
  evalLab?: EvalLabToolsPort;
}
export const managerCapability = definePack<ManagerCapabilityPorts, Record<string, unknown>>({
  name: 'manager',
  version: '1.0.0',
  description:
    'Manager observation and Eval Lab: manager_pulse / usage_report / issue_export plus eval_preset / eval_suite / eval_variant / eval_experiment / eval_participant / eval_trial / eval_runner',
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
          'Token and cost usage aggregated by day or by agent (groupBy day|agent) over an optional from/to window, grouped per issue (groupBy issue), per run (groupBy run: statusKey, nodeId, outcome, stopReason), or per workflow (groupBy workflow: key = workflow definition id, name = workflow name). Rows carry input/output tokens, cost in USD and run count.',
      },
      {
        name: 'issue_export',
        description:
          'Export issue chains for one board over a required from/to window with fireTrail, comments, attachments, runs (outcome, stopReason, per-run cost) and issue cost. Mandatory pagination (limit 50, max 200).',
      },
      ...EVAL_LAB_TOOL_DESCRIPTIONS.map((entry) => ({
        name: entry.name,
        description: entry.description,
      })),
    ],
    skills: [],
    hasSettings: false,
  },
  create: (ctx) => ({
    tools: createManagerTools({
      observation: ctx.ports.observation,
      ...(ctx.ports.evalLab === undefined ? {} : { evalLab: ctx.ports.evalLab }),
      resolveScope: () => ctx.scope,
    }),
  }),
});
