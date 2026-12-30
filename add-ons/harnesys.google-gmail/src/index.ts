import { defineAddon, startAddonProcess } from '@harnesys/sdk';
import { gmailLabelOptions } from './gmail-labels-route.ts';
import { gmailPoller } from './gmail-poller.ts';
import { gmailTools } from './gmail-tools.ts';
import { gmailTrigger } from './gmail-trigger.ts';
import { gmailNotify } from './notify.ts';

const ADDON_ID = 'harnesys.google-gmail';
const ADDON_VERSION = '1.6.0';

export const addon = defineAddon({
  tools: gmailTools,
  routes: { labels: gmailLabelOptions },
  triggers: { 'gmail.message': gmailTrigger },
  workers: { 'gmail-mail-poller': gmailPoller },
  notificationChannels: { email: gmailNotify },
});

if (import.meta.main) {
  await startAddonProcess({
    definition: addon,
    addon: { id: ADDON_ID, version: ADDON_VERSION },
  });
}
