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
  return [...items]
    .sort((a, b) => a.order - b.order)
    .map((i) => `- [${i.status}] id:${i.id} order:${i.order} title:"${escapeXml(i.title)}"`)
    .join('\n');
}
function activePlanText(
  plan: PlanSnapshot,
  nextItem: {
    id: string;
    title: string;
  },
): string {
  return `Tasks (use id, unique id prefix, or order in plan action "item_update"):
${planItemsBlock(plan.items)}
Next task: id:${nextItem.id} "${escapeXml(nextItem.title)}"
Mark the current task in_progress, implement, verify, then update it completed or failed with resultNote; batch one round of status changes in a single plan "item_update". Call plan action "get" for item descriptions and details. Do not invent ids — use one from the list above.`;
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
      if (
        !plan ||
        plan.status === 'completed' ||
        plan.status === 'cancelled' ||
        plan.status === 'failed'
      ) {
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
