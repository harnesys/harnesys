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
const MAX_LISTED_OPEN_ITEMS = 12;
const MAX_OVERVIEW_CHARS = 500;
const MAX_TITLE_CHARS = 160;
const MAX_DESCRIPTION_CHARS = 400;
function clipped(value: string, max: number): string {
  return value.length <= max ? value : `${value.slice(0, Math.max(1, max - 1))}…`;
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
    .map(
      (i) =>
        `- [${i.status}] id:${i.id} order:${i.order} title:"${escapeXml(clipped(i.title, MAX_TITLE_CHARS))}"`,
    )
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
  const openItems = plan.items.filter(
    (item) => item.status !== 'completed' && item.status !== 'cancelled',
  );
  const closedCount = plan.items.length - openItems.length;
  const shownItems = openItems.slice(0, MAX_LISTED_OPEN_ITEMS);
  const lines = [
    `Plan overview: "${escapeXml(clipped(plan.overview, MAX_OVERVIEW_CHARS))}"`,
    `Open tasks (use id, unique id prefix, or order in plan action "item_update"):`,
    ...(shownItems.length > 0 ? [planItemsBlock(shownItems)] : []),
  ];
  if (openItems.length > shownItems.length) {
    lines.push(
      `… +${openItems.length - shownItems.length} more open tasks — call plan action "get" for the full list.`,
    );
  }
  if (closedCount > 0) {
    lines.push(
      `${closedCount} completed/cancelled tasks hidden — call plan action "get" for history.`,
    );
  }
  lines.push(
    `Next task: id:${nextItem.id} "${escapeXml(clipped(nextItem.title, MAX_TITLE_CHARS))}" — ${escapeXml(clipped(nextItem.description, MAX_DESCRIPTION_CHARS))}`,
  );
  lines.push(
    'Mark the task in_progress, implement, verify, then update it completed or failed with resultNote; batch one round of status changes in a single plan "item_update". Do not invent ids; if unsure call plan action "get".',
  );
  return lines.join('\n');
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
