import { ProviderError } from '../../../../domain/apps/errors.ts';
import type {
  AccountConnectResult,
  AccountKindModule,
  ProviderHttp,
  WebhookCtx,
} from '../../../../domain/apps/provider-module.ts';
import type { JsonObject } from '../../../../domain/apps/records.ts';
import { defineProvider } from '../_kit/define.ts';
import { directConnect } from '../_kit/direct-connect.ts';
import { requireHttp } from '../_kit/http-classify.ts';
import { secureCompare } from '../_kit/signature.ts';
import { telegramAppKind, telegramUserKind } from './mtproto-kind.ts';

const PROVIDER_ID = 'telegram';
const API = 'https://api.telegram.org';

const accountKind: AccountKindModule = {
  descriptor: {
    kind: `${PROVIDER_ID}-bot`,
    provider: PROVIDER_ID,
    label: 'Telegram Bot',
    description:
      'Bot token plus the secret token Telegram sends with every webhook. Identity is the bot from getMe.',
    requiresApp: [],
    inputs: [
      {
        key: 'botToken',
        label: 'Bot token',
        type: 'secret',
        required: true,
        help: 'Issued by @BotFather.',
        placeholder: '123456:ABC-DEF…',
      },
      {
        key: 'secretToken',
        label: 'Webhook secret token',
        type: 'secret',
        required: true,
        generated: true,
        help: 'Generated here and sent to Telegram when the webhook is registered.',
      },
    ],
    scopes: { options: [], defaults: [] },
    access: { source: 'stored', keys: ['botToken', 'secretToken'] },
    endpoints: ['webhookUrl'],
  },
  secrets: ['botToken', 'secretToken'],
  egress: { hosts: ['api.telegram.org'] },
  connect: directConnect(async (ctx): Promise<AccountConnectResult> => {
    const botToken = String(ctx.inputs.botToken ?? '');
    const secretToken = String(ctx.inputs.secretToken ?? '');
    if (!botToken || !secretToken) {
      throw new ProviderError('invalid_input');
    }
    const bot = await getMe(ctx.http, botToken);
    return {
      externalAccountId: bot.id,
      label: bot.username ? `@${bot.username}` : bot.name,
      scopes: [],
      secrets: { botToken, secretToken },
      expiresAt: null,
      metadata: { username: bot.username },
    };
  }),
  async verify(ctx) {
    const bot = await getMe(ctx.http, ctx.credentials.botToken ?? '');
    return {
      identity: { externalAccountId: bot.id, label: bot.username ? `@${bot.username}` : bot.name },
      metadata: { username: bot.username },
    };
  },
  webhook: {
    async handle(ctx: WebhookCtx) {
      const secretToken = await ctx.secrets.require('secretToken');
      const supplied = header(ctx.request.headers, 'x-telegram-bot-api-secret-token') ?? '';
      if (!secureCompare(secretToken, supplied)) {
        throw new ProviderError('invalid_signature');
      }
      const parsed = parseBody(ctx.request.body);
      const updateId = parsed && typeof parsed.update_id === 'number' ? parsed.update_id : null;
      return {
        response: { status: 200 },
        events:
          updateId === null
            ? []
            : [
                {
                  type: 'telegram.update',
                  deliveryId: String(updateId),
                  occurredAt: ctx.now(),
                  payload: parsed as JsonObject,
                },
              ],
      };
    },
  },
  validateMetadata: (raw) => pick(raw, ['username']),
};

interface TelegramBot {
  id: string;
  username: string;
  name: string;
}

async function getMe(http: ProviderHttp, botToken: string): Promise<TelegramBot> {
  const outcome = requireHttp(
    await http.send({
      method: 'GET',
      url: `${API}/bot${botToken}/getMe`,
    }),
  );
  if (outcome.status === 401 || outcome.status === 404) {
    throw new ProviderError('invalid_credentials');
  }
  if (outcome.status < 200 || outcome.status >= 300 || !outcome.json) {
    throw new ProviderError('invalid_response');
  }
  const record = outcome.json as { ok?: unknown; result?: Record<string, unknown> };
  if (record.ok !== true || !record.result || typeof record.result.id !== 'number') {
    throw new ProviderError('invalid_response');
  }
  return {
    id: String(record.result.id),
    username: typeof record.result.username === 'string' ? record.result.username : '',
    name: typeof record.result.first_name === 'string' ? record.result.first_name : 'Telegram bot',
  };
}

function header(headers: Record<string, string>, name: string): string | null {
  const lower = name.toLowerCase();
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === lower) {
      return value;
    }
  }
  return null;
}

function parseBody(body: Uint8Array): Record<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(new TextDecoder().decode(body));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

function pick(raw: JsonObject, keys: string[]): JsonObject {
  const output: JsonObject = {};
  for (const key of keys) {
    const value = raw[key];
    if (typeof value === 'string') {
      output[key] = value;
    }
  }
  return output;
}

const ICON_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 240"><defs><linearGradient id="linear-gradient" x1="120" y1="240" x2="120" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#1d93d2"/><stop offset="1" stop-color="#38b0e3"/></linearGradient></defs><circle cx="120" cy="120" r="120" fill="url(#linear-gradient)"/><path d="M81.229,128.772l14.237,39.406s1.78,3.687,3.686,3.687,30.255-29.492,30.255-29.492l31.525-60.89L81.737,118.6Z" fill="#c8daea"/><path d="M100.106,138.878l-2.733,29.046s-1.144,8.9,7.754,0,17.415-15.763,17.415-15.763" fill="#a9c6d8"/><path d="M81.486,130.178,52.2,120.636s-3.5-1.42-2.373-4.64c.232-.664.7-1.229,2.1-2.2,6.489-4.523,120.106-45.36,120.106-45.36s3.208-1.081,5.1-.362a2.766,2.766,0,0,1,1.885,2.055,9.357,9.357,0,0,1,.254,2.585c-.009.752-.1,1.449-.169,2.542-.692,11.165-21.4,94.493-21.4,94.493s-1.239,4.876-5.678,5.043A8.13,8.13,0,0,1,146.1,172.5c-8.711-7.493-38.819-27.727-45.472-32.177a1.27,1.27,0,0,1-.546-.9c-.093-.469.417-1.05.417-1.05s52.426-46.6,53.821-51.492c.108-.379-.3-.566-.848-.4-3.482,1.281-63.844,39.4-70.506,43.607A3.21,3.21,0,0,1,81.486,130.178Z" fill="#fff"/></svg>';
export const telegramProvider = defineProvider({
  descriptor: {
    id: PROVIDER_ID,
    label: 'Telegram',
    description: 'Telegram bots with webhooks and user accounts connected by phone login.',
    iconSvg: ICON_SVG,
    iconColor: '#2AABEE',
    docsUrl: 'https://core.telegram.org/bots/api',
  },
  appKinds: [telegramAppKind],
  accountKinds: [accountKind, telegramUserKind],
});
