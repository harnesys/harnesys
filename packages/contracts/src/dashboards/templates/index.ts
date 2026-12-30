import { z } from 'zod';
import type { WidgetDoc } from '../doc.ts';
import { WidgetDocSchema, WidgetRectSchema } from '../doc.ts';
import { agentRosterTemplate } from './agent-roster.ts';
import { approvalsQueueTemplate } from './approvals-queue.ts';
import { blankTemplate } from './blank.ts';
import { clickCounterTemplate } from './click-counter.ts';
import type { WidgetTemplate } from './define.ts';
import { kpiThreadsTemplate } from './kpi-threads.ts';
import { notesTemplate } from './notes.ts';
import { proactivePulseTemplate } from './proactive-pulse.ts';
import { spendChartTemplate } from './spend-chart.ts';

export type { WidgetTemplate } from './define.ts';
export { defineWidgetTemplate } from './define.ts';

export const WidgetTemplateSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1).max(120),
  description: z.string().max(500),
  rect: WidgetRectSchema,
  doc: WidgetDocSchema,
});
export type WidgetTemplateDto = z.infer<typeof WidgetTemplateSchema>;

export const DashboardTemplatesResponseSchema = z.object({
  items: z.array(WidgetTemplateSchema),
});
export type DashboardTemplatesResponse = z.infer<typeof DashboardTemplatesResponseSchema>;

export const WIDGET_TEMPLATES: readonly WidgetTemplate[] = [
  blankTemplate,
  clickCounterTemplate,
  kpiThreadsTemplate,
  approvalsQueueTemplate,
  agentRosterTemplate,
  proactivePulseTemplate,
  spendChartTemplate,
  notesTemplate,
];

export function widgetTemplateById(id: string): WidgetTemplate | undefined {
  return WIDGET_TEMPLATES.find((template) => template.id === id);
}

/** Copies the template doc, substituting `:orgId` into org API source paths. */
export function materializeWidgetTemplate(template: WidgetTemplate, orgId: string): WidgetDoc {
  return {
    ...template.doc,
    sources: template.doc.sources.map((source) =>
      source.kind === 'orgApi'
        ? { ...source, path: source.path.replaceAll(':orgId', orgId) }
        : source,
    ),
  };
}
