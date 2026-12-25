import { definePack } from '../../domain/pack.ts';
import type { PlanPort, PlanSnapshot } from '../../ports/plan.ts';
import { createPlanTools } from './create-plan-tools.ts';
export interface PlanCapabilityPorts {
  plan: PlanPort;
}
function escapeXml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}
function planItemsBlock(
  items: Array<{
    id: string;
    order: number;
    title: string;
    status: string;
  }>,
): string {
  return items
    .map((i) => `- [${i.status}] id:${i.id} order:${i.order} title:"${escapeXml(i.title)}"`)
    .join('\n');
}
function activePlanText(
  plan: PlanSnapshot,
  nextItem: {
    id: string;
    title: string;
    description: string;
  },
): string {
  return `Plan overview: "${escapeXml(plan.overview)}"
Tasks (use id, unique id prefix, or order from this list for plan action "item_update"):
${planItemsBlock(plan.items)}
Next task: id:${nextItem.id} "${escapeXml(nextItem.title)}" — ${escapeXml(nextItem.description)}
For each task: mark in_progress, implement, verify, then mark completed (or failed) with resultNote. Group status changes of one round into a single plan call with action "item_update" and the items array instead of one call per task. Do not invent ids — use one from the list above; if unsure call plan with action "get".`;
}
export const planCapability = definePack<PlanCapabilityPorts, Record<string, unknown>>({
  name: 'plan',
  version: '1.0.0',
  description: 'Thread execution plans: plan with action save / get / delete / item_update',
  icon: 'plan',
  meta: {
    tools: [
      {
        name: 'plan',
        description:
          'Manage the execution plan for this thread by action: save (create or overwrite with overview and ordered items), get (read plan and item statuses), delete (remove the plan), item_update (update task statuses one by one or as an items batch).',
      },
    ],
    skills: [],
    hasSettings: false,
  },
  create: (ctx) => ({
    tools: createPlanTools({
      plan: ctx.ports.plan,
      resolveScope: () => ctx.scope,
    }),
    notes: async () => {
      let plan: PlanSnapshot | null = null;
      try {
        plan = await ctx.ports.plan.get(ctx.scope);
      } catch {
        return [];
      }
      if (!plan || plan.status === 'completed' || plan.status === 'cancelled') {
        return [];
      }
      const next =
        plan.items.find((item) => item.status === 'in_progress') ??
        plan.items.find((item) => item.status === 'pending');
      if (!next) {
        return [];
      }
      return [{ tag: 'active-plan', text: activePlanText(plan, next) }];
    },
  }),
});
