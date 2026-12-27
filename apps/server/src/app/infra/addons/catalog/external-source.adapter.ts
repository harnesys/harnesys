import { Injectable } from '@harnesys/brix';
import { AddonException } from '../../../domain/addons/errors.ts';
import type {
  AddonStagePlan,
  AddonStageRequest,
} from '../../../domain/addons/ports/addon-source.port.ts';
import {
  AddonSourcePort,
  EXTERNAL_ADDON_SOURCE_DISABLED,
} from '../../../domain/addons/ports/addon-source.port.ts';

@Injectable()
export class ExternalAddonSourceAdapter extends AddonSourcePort {
  override async stage(_request: AddonStageRequest): Promise<AddonStagePlan> {
    throw new AddonException('unsupported', 409, EXTERNAL_ADDON_SOURCE_DISABLED);
  }

  override release(_planId: string): void {
    throw new AddonException('unsupported', 409, EXTERNAL_ADDON_SOURCE_DISABLED);
  }
}
