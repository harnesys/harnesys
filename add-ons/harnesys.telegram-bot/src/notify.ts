import { type AddonContext, AddonError, type NotificationChannelHandler } from '@harnesys/sdk';
import { call } from './bot-api.ts';

export const telegramNotify: NotificationChannelHandler = async (params, ctx: AddonContext) => {
  const chat = params.recipient.chatId;
  if (chat === undefined || chat === '') {
    throw new AddonError('invalid_params', { detail: 'notification recipient has no chatId' });
  }
  await call(ctx, 'sendMessage', { chat_id: chat, text: `${params.title}\n${params.text}` });
};
