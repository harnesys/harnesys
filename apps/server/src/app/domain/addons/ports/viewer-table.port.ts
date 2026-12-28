import type { L10n } from '@harnesys/sdk';

export type AddonViewerMode = 'view' | 'edit';
export type AddonViewerEncoding = 'utf8' | 'base64';

export interface AddonViewerEntryView {
  addonId: string;
  viewerId: string;
  title: L10n;
  extensions: readonly string[];
  route: string;
  mode: AddonViewerMode;
  encoding?: AddonViewerEncoding;
  create: boolean;
  createLabel?: L10n;
  /** Descriptor icon resolved for display: lucide name or inline SVG data URI. */
  icon?: string;
}

export abstract class AddonViewerTablePort {
  abstract list(orgId: string): AddonViewerEntryView[];
}
