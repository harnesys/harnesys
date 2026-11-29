import type { TriggerPair } from '@harnesys/sdk';
import { defineAddon, startAddonProcess } from '@harnesys/sdk';

const ADDON_ID = 'harnesys.events';
const ADDON_VERSION = '1.0.0';

const noopPair: TriggerPair = {
  start: async () => {},
  stop: async () => {},
};

export const addon = defineAddon({
  triggers: {
    run: noopPair,
    issue: noopPair,
    approval: noopPair,
    source: noopPair,
    custom: noopPair,
  },
});

if (import.meta.main) {
  await startAddonProcess({
    definition: addon,
    addon: { id: ADDON_ID, version: ADDON_VERSION },
  });
}
