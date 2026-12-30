export interface AddonDashboardTemplateView {
  addonId: string;
  templateId: string;
  title: string;
  description: string;
  rect: { x: number; y: number; w: number; h: number };
  /** WidgetDoc JSON with `:orgId` placeholders in org API paths. */
  doc: Record<string, unknown>;
}

export interface AddonDashboardCatalogEntryView {
  addonId: string;
  entryId: string;
  label: string;
  description: string;
  method: 'GET' | 'POST';
  /** Add-on route path, relative to the add-on route prefix (for example `/schedules`). */
  path: string;
  querySchema?: Record<string, unknown>;
  responseSchema: Record<string, unknown>;
  refreshTopics: readonly string[];
  templates: readonly AddonDashboardTemplateView[];
}

/**
 * Dashboard data sources and widget templates contributed by enabled add-ons
 * for one organization. The host merges them into the dashboard catalog at read
 * time; core contracts never mention a concrete add-on.
 */
export abstract class AddonDashboardCatalogPort {
  abstract list(orgId: string): AddonDashboardCatalogEntryView[];
}
