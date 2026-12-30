import type { WidgetDoc, WidgetRect, WidgetTemplate } from '@harnesys/contracts';
import { materializeWidgetTemplate, WIDGET_TEMPLATES } from '@harnesys/contracts';

export type { WidgetTemplate } from '@harnesys/contracts';
export { WIDGET_TEMPLATES };

export interface WidgetTemplateSummary {
  id: string;
  title: string;
  description: string;
  rect: WidgetRect;
  itemCount: number;
  sourceCount: number;
}

export function widgetTemplateById(
  id: string,
  templates: readonly WidgetTemplate[] = WIDGET_TEMPLATES,
) {
  return templates.find((template) => template.id === id);
}

export function materializeTemplate(template: WidgetTemplate, orgId: string) {
  return materializeWidgetTemplate(template, orgId) as WidgetDoc;
}

export function widgetTemplateSummaries(
  templates: readonly WidgetTemplate[] = WIDGET_TEMPLATES,
): WidgetTemplateSummary[] {
  return templates.map((template) => ({
    id: template.id,
    title: template.title,
    description: template.description,
    rect: template.rect,
    itemCount: template.doc.items.length,
    sourceCount: template.doc.sources.length,
  }));
}
