import type { AddonContext, NotificationChannelHandler } from '@harnesys/sdk';
import { AddonError, defineAddon, startAddonProcess } from '@harnesys/sdk';

const ADDON_ID = 'harnesys.notify-webhook';
const ADDON_VERSION = '1.0.0';

const webhookChannel: NotificationChannelHandler = async (params, ctx: AddonContext) => {
  const url = params.recipient.url;
  if (url === undefined || url === '') {
    throw new AddonError('invalid_params', { detail: 'recipient has no url' });
  }
  const response = await ctx.http.fetch({
    url,
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      title: params.title,
      text: params.text,
      fields: params.fields,
      event: params.event,
      instanceId: params.instanceId,
    }),
  });
  if (response.status < 200 || response.status >= 300) {
    throw new AddonError('unavailable', {
      detail: `webhook endpoint responded ${response.status}`,
      retryable: response.status >= 500,
    });
  }
};

export const addon = defineAddon({
  notificationChannels: { webhook: webhookChannel },
});

if (import.meta.main) {
  await startAddonProcess({
    definition: addon,
    addon: { id: ADDON_ID, version: ADDON_VERSION },
  });
}
