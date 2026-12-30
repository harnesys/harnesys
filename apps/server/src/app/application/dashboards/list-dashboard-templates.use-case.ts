import { Injectable } from '@harnesys/brix';
import type { DashboardTemplatesResponse, WidgetTemplate } from '@harnesys/contracts';
import { WIDGET_TEMPLATES, WidgetDocSchema } from '@harnesys/contracts';
import { AddonDashboardCatalogPort } from '../../domain/addons/ports/dashboard-catalog.port.ts';

@Injectable()
export class ListDashboardTemplatesUseCase {
  constructor(private readonly addons: AddonDashboardCatalogPort) {}

  execute(orgId: string): DashboardTemplatesResponse {
    const contributed: WidgetTemplate[] = this.addons.list(orgId).flatMap((entry) =>
      entry.templates.map((template) => ({
        id: `${entry.addonId}:${template.templateId}`,
        title: template.title,
        description: template.description,
        rect: { ...template.rect },
        doc: WidgetDocSchema.parse(template.doc),
      })),
    );
    return { items: [...WIDGET_TEMPLATES, ...contributed] };
  }
}
