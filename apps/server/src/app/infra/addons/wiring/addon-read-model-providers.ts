import {
  AddonConfigReadPort,
  AddonDataExportPort,
  AddonLogReaderPort,
} from '../../../domain/addons/ports/addon-read-models.port.ts';
import { AddonDashboardCatalogPort } from '../../../domain/addons/ports/dashboard-catalog.port.ts';
import { PermissionDefinitionsPort } from '../../../domain/addons/ports/permission-definitions.port.ts';
import { AddonRouteTablePort } from '../../../domain/addons/ports/route-table.port.ts';
import { AddonViewerTablePort } from '../../../domain/addons/ports/viewer-table.port.ts';
import {
  AddonConfigReadAdapter,
  AddonDataExportAdapter,
  AddonLogReaderAdapter,
  DashboardCatalogPortAdapter,
  PermissionDefinitionsPortAdapter,
  RouteTablePortAdapter,
  ViewerTablePortAdapter,
} from './addon-read-models.adapter.ts';

export const ADDON_READ_MODEL_PROVIDERS = [
  RouteTablePortAdapter,
  PermissionDefinitionsPortAdapter,
  ViewerTablePortAdapter,
  DashboardCatalogPortAdapter,
  AddonLogReaderAdapter,
  AddonDataExportAdapter,
  AddonConfigReadAdapter,
  {
    provide: AddonRouteTablePort,
    useFactory: (a: RouteTablePortAdapter) => a,
    inject: [RouteTablePortAdapter],
  },
  {
    provide: AddonViewerTablePort,
    useFactory: (a: ViewerTablePortAdapter) => a,
    inject: [ViewerTablePortAdapter],
  },
  {
    provide: AddonDashboardCatalogPort,
    useFactory: (a: DashboardCatalogPortAdapter) => a,
    inject: [DashboardCatalogPortAdapter],
  },
  {
    provide: PermissionDefinitionsPort,
    useFactory: (a: PermissionDefinitionsPortAdapter) => a,
    inject: [PermissionDefinitionsPortAdapter],
  },
  {
    provide: AddonLogReaderPort,
    useFactory: (a: AddonLogReaderAdapter) => a,
    inject: [AddonLogReaderAdapter],
  },
  {
    provide: AddonDataExportPort,
    useFactory: (a: AddonDataExportAdapter) => a,
    inject: [AddonDataExportAdapter],
  },
  {
    provide: AddonConfigReadPort,
    useFactory: (a: AddonConfigReadAdapter) => a,
    inject: [AddonConfigReadAdapter],
  },
];
