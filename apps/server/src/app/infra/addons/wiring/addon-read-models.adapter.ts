import { Injectable } from '@harnesys/brix';
import type { PermissionDefinition } from '../../../domain/addons/permissions.ts';
import { AddonPackageCatalogPort } from '../../../domain/addons/ports/addon-package-catalog.port.ts';
import type { AddonLogLineView } from '../../../domain/addons/ports/addon-read-models.port.ts';
import {
  AddonConfigReadPort,
  AddonDataExportPort,
  AddonLogReaderPort,
} from '../../../domain/addons/ports/addon-read-models.port.ts';
import type {
  AddonDashboardCatalogEntryView,
  AddonDashboardTemplateView,
} from '../../../domain/addons/ports/dashboard-catalog.port.ts';
import { AddonDashboardCatalogPort } from '../../../domain/addons/ports/dashboard-catalog.port.ts';
import { PermissionDefinitionsPort } from '../../../domain/addons/ports/permission-definitions.port.ts';
import type {
  AddonRouteEntryView,
  AddonRouteMatch,
} from '../../../domain/addons/ports/route-table.port.ts';
import { AddonRouteTablePort } from '../../../domain/addons/ports/route-table.port.ts';
import type { AddonViewerEntryView } from '../../../domain/addons/ports/viewer-table.port.ts';
import { AddonViewerTablePort } from '../../../domain/addons/ports/viewer-table.port.ts';
import { resolveAddonIconRef } from '../catalog/addon-icon.ts';
import { PermissionDefinitionRegistry } from '../dispatcher/permission-definitions.ts';
import { AddonConfigReadModel } from '../families/config/config.family.ts';
import type { AddonDashboardEntry } from '../families/dashboard/dashboard.family.ts';
import { AddonDashboardTable } from '../families/dashboard/dashboard.family.ts';
import { AddonRouteTable } from '../families/route/route.family.ts';
import type { AddonViewerEntry } from '../families/viewer/viewer.family.ts';
import { AddonViewerTable } from '../families/viewer/viewer.family.ts';
import { AddonDbAccessAdapter } from './addon-db-access.adapter.ts';
import { AddonLogSinkAdapter } from './addon-log-sink.adapter.ts';

@Injectable()
export class RouteTablePortAdapter extends AddonRouteTablePort {
  constructor(private readonly table: AddonRouteTable) {
    super();
  }

  override resolve(
    orgId: string,
    addonId: string,
    method: string,
    path: string,
  ): AddonRouteMatch | null {
    return this.table.resolve(orgId, addonId, method, path);
  }

  override list(orgId: string, addonId: string): AddonRouteEntryView[] {
    return this.table.list(orgId, addonId).map((entry) => ({
      routeId: entry.routeId,
      method: entry.method,
      path: entry.path,
      role: entry.role,
      exposure: entry.exposure,
      bodyLimitKb: entry.bodyLimitKb,
    }));
  }
}

@Injectable()
export class ViewerTablePortAdapter extends AddonViewerTablePort {
  constructor(
    private readonly table: AddonViewerTable,
    private readonly catalog: AddonPackageCatalogPort,
  ) {
    super();
  }

  override list(orgId: string): AddonViewerEntryView[] {
    return this.table.list(orgId).map((entry) => {
      const icon = this.resolveIcon(entry);
      return {
        addonId: entry.owner.addonId,
        viewerId: entry.viewerId,
        title: entry.title,
        extensions: [...entry.extensions],
        route: entry.route,
        mode: entry.mode,
        ...(entry.encoding === undefined ? {} : { encoding: entry.encoding }),
        create: entry.create,
        ...(entry.createLabel === undefined ? {} : { createLabel: entry.createLabel }),
        ...(icon === undefined ? {} : { icon }),
      };
    });
  }

  private resolveIcon(entry: AddonViewerEntry): string | undefined {
    if (entry.icon === undefined) {
      return undefined;
    }
    const pkg = this.catalog.find(entry.owner.addonId);
    if (!pkg) {
      return undefined;
    }
    return resolveAddonIconRef(pkg.root, entry.icon);
  }
}

@Injectable()
export class DashboardCatalogPortAdapter extends AddonDashboardCatalogPort {
  constructor(private readonly table: AddonDashboardTable) {
    super();
  }

  override list(orgId: string): AddonDashboardCatalogEntryView[] {
    return this.table.list(orgId).map((entry) => {
      const templates: AddonDashboardTemplateView[] = entry.templates.map((template) => ({
        addonId: entry.owner.addonId,
        templateId: template.templateId,
        title: template.title,
        description: template.description,
        rect: { ...template.rect },
        doc: template.doc,
      }));
      return entryView(entry, templates);
    });
  }
}

function entryView(
  entry: AddonDashboardEntry,
  templates: readonly AddonDashboardTemplateView[],
): AddonDashboardCatalogEntryView {
  return {
    addonId: entry.owner.addonId,
    entryId: entry.entryId,
    label: entry.label,
    description: entry.description,
    method: entry.method,
    path: entry.path,
    ...(entry.querySchema === undefined ? {} : { querySchema: entry.querySchema }),
    responseSchema: entry.responseSchema,
    refreshTopics: [...entry.refreshTopics],
    templates,
  };
}

@Injectable()
export class PermissionDefinitionsPortAdapter extends PermissionDefinitionsPort {
  constructor(private readonly registry: PermissionDefinitionRegistry) {
    super();
  }

  override get(id: string): PermissionDefinition | undefined {
    return this.registry.get(id);
  }

  override all(): readonly PermissionDefinition[] {
    return this.registry.all();
  }
}

@Injectable()
export class AddonLogReaderAdapter extends AddonLogReaderPort {
  constructor(private readonly sink: AddonLogSinkAdapter) {
    super();
  }

  override tail(orgId: string, addonId: string, since: number): AddonLogLineView[] {
    return this.sink.tail(orgId, addonId, since);
  }
}

const MAX_EXPORT_ROWS_PER_TABLE = 1000;

@Injectable()
export class AddonDataExportAdapter extends AddonDataExportPort {
  constructor(private readonly databases: AddonDbAccessAdapter) {
    super();
  }

  override async export(orgId: string, addonId: string): Promise<Record<string, unknown>> {
    const tables = (await this.databases.all(
      orgId,
      addonId,
      "select name from sqlite_master where type = 'table' and name not like 'sqlite_%'",
    )) as Array<{ name: string }>;
    const exported: Record<string, unknown> = {};
    for (const table of tables) {
      const name = table.name;
      if (!name) {
        continue;
      }
      exported[name] = await this.databases.all(
        orgId,
        addonId,
        `select * from "${name.replace(/"/g, '""')}" limit ${MAX_EXPORT_ROWS_PER_TABLE}`,
      );
    }
    return exported;
  }
}

@Injectable()
export class AddonConfigReadAdapter extends AddonConfigReadPort {
  constructor(private readonly readModel: AddonConfigReadModel) {
    super();
  }

  override async values(orgId: string, addonId: string): Promise<Record<string, unknown>> {
    return await this.readModel.values(orgId, addonId);
  }
}
