import { defineAddon, startAddonProcess } from '@harnesys/sdk';
import { telegramNotify } from './notify.ts';
import { poller } from './poller.ts';
import { chats, pair, unbind } from './routes.ts';
import { telegramTransport } from './transport.ts';

const ADDON_ID = 'harnesys.telegram-bot';
const ADDON_VERSION = '1.4.0';

export const addon = defineAddon({
  transport: telegramTransport,
  workers: { poller },
  routes: { chats, pair, unbind },
  notificationChannels: { telegram: telegramNotify },
});

if (import.meta.main) {
  await startAddonProcess({
    definition: addon,
    addon: { id: ADDON_ID, version: ADDON_VERSION },
  });
}
