import type { AddonContext } from '@harnesys/sdk';
import { encodeBase64Url, GMAIL_API, gmailJson } from './gmail-client.ts';
import type { GmailMessageWire } from './gmail-message.ts';

export interface GmailSendInput {
  to: string;
  subject: string;
  body: string;
  cc?: string;
  accountId?: string;
}

function rfc822Of(message: { to: string; subject: string; body: string; cc?: string }): string {
  const headers = [
    `To: ${message.to}`,
    ...(message.cc === undefined ? [] : [`Cc: ${message.cc}`]),
    `Subject: ${message.subject}`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset="UTF-8"',
  ];
  return `${headers.join('\r\n')}\r\n\r\n${message.body.replace(/\r?\n/g, '\r\n')}\r\n`;
}

export async function sendGmailMessage(
  ctx: AddonContext,
  input: GmailSendInput,
): Promise<GmailMessageWire> {
  const raw = encodeBase64Url(new TextEncoder().encode(rfc822Of(input)));
  return await gmailJson<GmailMessageWire>(ctx, {
    ...(input.accountId === undefined ? {} : { accountId: input.accountId }),
    method: 'POST',
    url: `${GMAIL_API}/messages/send`,
    body: JSON.stringify({ raw }),
  });
}
