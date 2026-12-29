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

const ENCODED_WORD_TEXT_MAX = 60;

/** RFC 2047 encoded-word for a header value. ASCII stays literal. */
export function encodeHeaderValue(value: string): string {
  const cleaned = value.replace(/[\r\n]+/g, ' ').trim();
  if (cleaned === '' || /^[\t\x20-\x7e]*$/.test(cleaned)) {
    return cleaned;
  }
  const words: string[] = [];
  let chunk = '';
  for (const char of cleaned) {
    const next = chunk + char;
    if (
      Buffer.from(next, 'utf8').toString('base64').length > ENCODED_WORD_TEXT_MAX &&
      chunk !== ''
    ) {
      words.push(encodedWordOf(chunk));
      chunk = char;
      continue;
    }
    chunk = next;
  }
  if (chunk !== '') {
    words.push(encodedWordOf(chunk));
  }
  return words.join('\r\n ');
}

function encodedWordOf(text: string): string {
  return `=?UTF-8?B?${Buffer.from(text, 'utf8').toString('base64')}?=`;
}

export function rfc822Of(message: {
  to: string;
  subject: string;
  body: string;
  cc?: string;
}): string {
  const headers = [
    `To: ${message.to.replace(/[\r\n]+/g, ' ').trim()}`,
    ...(message.cc === undefined ? [] : [`Cc: ${message.cc.replace(/[\r\n]+/g, ' ').trim()}`]),
    `Subject: ${encodeHeaderValue(message.subject)}`,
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
