import { type AddonContext, AddonError, type NotificationChannelHandler } from '@harnesys/sdk';
import { messageMetaOf } from './gmail-message.ts';
import { sendGmailMessage } from './send.ts';

function bodyOf(params: { text: string; fields: Array<{ label: string; value: string }> }): string {
  const fieldLines = params.fields.map((field) => `${field.label}: ${field.value}`);
  return [params.text, ...fieldLines].filter((line) => line !== '').join('\n');
}

export const gmailNotify: NotificationChannelHandler = async (params, ctx: AddonContext) => {
  const to = params.recipient.to;
  if (to === undefined || to === '') {
    throw new AddonError('invalid_params', { detail: 'notification recipient has no to address' });
  }
  const sent = await sendGmailMessage(ctx, {
    to,
    subject: params.title,
    body: bodyOf(params),
  });
  const meta = messageMetaOf(sent);
  await ctx.log.info('notification email sent', {
    messageId: meta.id,
    instanceId: params.instanceId,
  });
};
