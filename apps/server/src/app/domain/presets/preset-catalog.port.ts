import type { CatalogItem, PresetDetail, PresetKind, PresetOrigin } from '@harnesys/contracts';

export interface PresetCatalogFilter {
  kind?: PresetKind;
  origin?: PresetOrigin;
}

export abstract class PresetCatalogPort {
  abstract list(filter?: PresetCatalogFilter): Promise<CatalogItem[]>;
  abstract listDetailed(filter?: PresetCatalogFilter): Promise<PresetDetail[]>;
  abstract get(kind: PresetKind, id: string): Promise<PresetDetail | null>;
}
