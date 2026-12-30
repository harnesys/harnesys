import type { AddonContext, ToolHandler } from '@harnesys/sdk';
import { accessContextOf, blockedError, wireBlocked } from './gmail-access.ts';
import { GMAIL_API, gmailError, gmailFetch, gmailJson } from './gmail-client.ts';
import { accountOf, booleanOf, requiredTextOf } from './gmail-input.ts';
import type { GmailMessageWire } from './gmail-message.ts';

export const deleteMessage: ToolHandler = async (
  input: Record<string, unknown>,
  ctx: AddonContext,
) => {
  const messageId = requiredTextOf(input, 'messageId');
  const permanent = booleanOf(input, 'permanent') ?? false;
  const account = accountOf(input);
  const { policy, accountId } = await accessContextOf(ctx, account.accountId);
  const wire = await gmailJson<GmailMessageWire>(ctx, {
    ...account,
    url: `${GMAIL_API}/messages/${encodeURIComponent(messageId)}?format=full`,
  });
  if (wireBlocked(policy, accountId, wire)) {
    throw blockedError();
  }
  const url = `${GMAIL_API}/messages/${encodeURIComponent(messageId)}`;
  if (permanent) {
    const result = await gmailFetch(ctx, { ...account, method: 'DELETE', url });
    if (result.status < 200 || result.status >= 300) {
      throw gmailError(result.status, result.text);
    }
  } else {
    await gmailJson<GmailMessageWire>(ctx, { ...account, method: 'POST', url: `${url}/trash` });
  }
  await ctx.log.info('gmail message deleted', { messageId, permanent });
  return { ok: true, messageId, permanent } satisfies {
    ok: boolean;
    messageId: string;
    permanent: boolean;
  };
};
