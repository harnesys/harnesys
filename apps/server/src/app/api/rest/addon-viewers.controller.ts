import { Controller, Get, Param, UseGuards } from '@harnesys/brix';
import { resolveL10n } from '@harnesys/sdk';
import { AddonViewerTablePort } from '../../domain/addons/ports/viewer-table.port.ts';
import { OrgAccessGuard } from '../guards/org-access.guard.ts';

export interface AddonViewerView {
  addonId: string;
  id: string;
  title: string;
  extensions: string[];
  route: string;
  mode: 'view' | 'edit';
  encoding?: 'utf8' | 'base64';
  create: boolean;
  createLabel?: string;
  icon?: string;
}

export interface AddonViewerListResponse {
  viewers: AddonViewerView[];
}

@UseGuards(OrgAccessGuard)
@Controller('orgs/:orgId/addon-viewers')
export class AddonViewersController {
  constructor(private readonly viewers: AddonViewerTablePort) {}

  @Get()
  list(@Param('orgId') orgId: string): AddonViewerListResponse {
    return {
      viewers: this.viewers.list(orgId).map((entry) => ({
        addonId: entry.addonId,
        id: entry.viewerId,
        title: resolveL10n(entry.title, { locale: 'en' }),
        extensions: [...entry.extensions],
        route: entry.route,
        mode: entry.mode,
        ...(entry.encoding === undefined ? {} : { encoding: entry.encoding }),
        create: entry.create,
        ...(entry.createLabel === undefined
          ? {}
          : { createLabel: resolveL10n(entry.createLabel, { locale: 'en' }) }),
        ...(entry.icon === undefined ? {} : { icon: entry.icon }),
      })),
    };
  }
}
