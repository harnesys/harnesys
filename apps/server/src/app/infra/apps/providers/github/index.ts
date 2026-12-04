import { ProviderError } from '../../../../domain/apps/errors.ts';
import type {
  AccountConnectResult,
  AccountKindModule,
  AppKindModule,
  AppSetupResult,
  ConnectHandler,
  ConnectResumeCtx,
} from '../../../../domain/apps/provider-module.ts';
import type { JsonObject } from '../../../../domain/apps/records.ts';

import { defineProvider } from '../_kit/define.ts';
import { requireHttp } from '../_kit/http-classify.ts';
import { signAppJwt } from '../_kit/jwt.ts';
import { hmacSha256, secureCompare } from '../_kit/signature.ts';
import {
  asJsonObject,
  githubEventType,
  installationEffects,
  installationRef,
  lowerHeader,
  manifestOf,
  manifestPage,
  manifestStateOf,
  organizationFieldSpec,
  organizationOf,
  parseBody,
} from './support.ts';

const PROVIDER_ID = 'github';
const API = 'https://api.github.com';

const setup: ConnectHandler<AppSetupResult> = {
  async start(ctx) {
    return {
      type: 'wait',
      launch: {
        kind: 'form',
        fields: [organizationFieldSpec()],
        text: 'Register the GitHub App on a personal account, or enter an organization to register it under the organization.',
      },
      state: { manifestState: ctx.state },
      ttlSec: 900,
    };
  },
  async resume(ctx) {
    const code = ctx.params.code;
    if (!code) {
      return {
        type: 'wait',
        launch: {
          kind: 'html',
          html: manifestPage(manifestStateOf(ctx), manifestOf(ctx), organizationOf(ctx)),
          formActionHosts: ['github.com'],
        },
        state: {},
        ttlSec: 900,
      };
    }
    const outcome = requireHttp(
      await ctx.http.send({
        method: 'POST',
        url: `${API}/app-manifests/${encodeURIComponent(code)}/conversions`,
        headers: { accept: 'application/vnd.github+json' },
      }),
    );
    if (outcome.status === 404) {
      throw new ProviderError('invalid_input');
    }
    if (!outcome.json) {
      throw new ProviderError('invalid_response');
    }
    const record = outcome.json as Record<string, unknown>;
    if (typeof record.id !== 'number' || typeof record.pem !== 'string') {
      throw new ProviderError('invalid_response');
    }
    const secrets: Record<string, string> = { privateKey: record.pem };
    if (typeof record.webhook_secret === 'string') {
      secrets.webhookSecret = record.webhook_secret;
    }
    if (typeof record.client_secret === 'string') {
      secrets.clientSecret = record.client_secret;
    }
    return {
      type: 'done',
      result: {
        label: typeof record.name === 'string' ? record.name : `GitHub App ${record.id}`,
        values: {
          appId: String(record.id),
          slug: typeof record.slug === 'string' ? record.slug : '',
          clientId: typeof record.client_id === 'string' ? record.client_id : '',
        },
        secrets,
        metadata: {},
      },
    };
  },
};

const appKind: AppKindModule = {
  descriptor: {
    kind: `${PROVIDER_ID}-app`,
    provider: PROVIDER_ID,
    label: 'GitHub App',
    description:
      'GitHub App registration with its private key and webhook secret. Installations connect as accounts.',
    fields: [
      { key: 'appId', label: 'App ID', type: 'text', required: true },
      { key: 'slug', label: 'App slug', type: 'text', required: true },
      { key: 'privateKey', label: 'Private key (PEM)', type: 'secret', required: true },
      { key: 'webhookSecret', label: 'Webhook secret', type: 'secret', required: false },
      { key: 'clientId', label: 'Client ID', type: 'text', required: false, editable: true },
      { key: 'clientSecret', label: 'Client secret', type: 'secret', required: false },
    ],
    help: {
      steps: [
        'Let Harnesys create the GitHub App automatically, on your personal account or under an organization, or create one manually in GitHub settings.',
        'Register the redirect URI and webhook URL shown here on the App, and set the Setup URL to the same redirect URI.',
        'Grant the permissions the addon needs and install the App on an organization or repositories.',
        'Pushing commits requires the Contents: read and write permission. Apps created earlier with read-only Contents must be updated in GitHub settings.',
      ],
      consoleUrl: 'https://github.com/settings/apps',
    },
    endpoints: ['redirectUri', 'webhookUrl'],
  },
  secrets: ['privateKey', 'webhookSecret', 'clientSecret'],
  egress: { hosts: ['api.github.com', 'github.com'] },
  setup,
  webhook: {
    async handle(ctx) {
      if (ctx.target.type !== 'app') {
        throw new ProviderError('invalid_input');
      }
      const secret = await ctx.secrets.require('webhookSecret');
      const supplied = lowerHeader(ctx.request.headers, 'x-hub-signature-256') ?? '';
      const expected = `sha256=${hmacSha256(ctx.request.body, secret, 'hex')}`;
      if (!secureCompare(expected, supplied)) {
        throw new ProviderError('invalid_signature');
      }
      const parsed = parseBody(ctx.request.body);
      const deliveryId = lowerHeader(ctx.request.headers, 'x-github-delivery') ?? '';
      if (!parsed || !deliveryId) {
        throw new ProviderError('invalid_input');
      }
      const effects = installationEffects(parsed);
      const accountRef = installationRef(parsed);
      return {
        response: { status: 200 },
        events: [
          {
            type: githubEventType(parsed),
            deliveryId,
            occurredAt: ctx.now(),
            payload: asJsonObject(parsed),
            ...(accountRef ? { account: accountRef } : {}),
          },
        ],
        ...(effects.length > 0 ? { effects } : {}),
      };
    },
  },
  validateMetadata: () => ({}),
};

const connect: ConnectHandler<AccountConnectResult> = {
  async start(ctx) {
    const slug = String(ctx.app?.values.slug ?? '');
    if (!slug) {
      throw new ProviderError('invalid_credentials');
    }
    return {
      type: 'wait',
      launch: {
        kind: 'redirect',
        url: `https://github.com/apps/${encodeURIComponent(slug)}/installations/new?state=${encodeURIComponent(ctx.state)}`,
      },
      state: {},
      ttlSec: 900,
    };
  },
  async resume(ctx) {
    const installationId = ctx.params.installation_id;
    if (!installationId) {
      throw new ProviderError(ctx.params.setup_action === 'cancelled' ? 'denied' : 'invalid_input');
    }
    const installation = await fetchInstallation(ctx, installationId);
    return {
      type: 'done',
      result: {
        externalAccountId: String(installation.id),
        label: installation.login,
        scopes: [],
        secrets: {},
        expiresAt: null,
        metadata: { installationId: installation.id },
      },
    };
  },
};

const accountKind: AccountKindModule = {
  descriptor: {
    kind: `${PROVIDER_ID}-installation`,
    provider: PROVIDER_ID,
    label: 'GitHub installation',
    description:
      'Installation of the GitHub App on an account. Tokens are issued from the App private key on demand.',
    requiresApp: [`${PROVIDER_ID}-app`],
    inputs: [],
    scopes: { options: [], defaults: [] },
    access: { source: 'derived', keys: ['token'] },
    endpoints: [],
  },
  secrets: [],
  egress: { hosts: ['api.github.com'] },
  connect,
  async verify(ctx) {
    const installationId = installationIdOf(ctx.account.metadata);
    const outcome = requireHttp(
      await ctx.http.send({
        method: 'GET',
        url: `${API}/installation/repositories`,
        headers: authHeader(ctx.credentials.token ?? ''),
      }),
    );
    if (outcome.status === 401) {
      throw new ProviderError('invalid_credentials');
    }
    if (outcome.status === 403) {
      throw new ProviderError('insufficient_scopes');
    }
    if (outcome.status < 200 || outcome.status >= 300) {
      throw new ProviderError(outcome.status === 404 ? 'not_found' : 'provider_unavailable');
    }
    return {
      identity: { externalAccountId: String(installationId) },
      metadata: { installationId },
    };
  },
  access: {
    async resolve(ctx) {
      const installationId = installationIdOf(ctx.account.metadata);
      const appJwt = await appJwtOf(ctx);
      const outcome = requireHttp(
        await ctx.http.send({
          method: 'POST',
          url: `${API}/app/installations/${installationId}/access_tokens`,
          headers: { ...authHeader(appJwt), accept: 'application/vnd.github+json' },
        }),
      );
      if (outcome.status === 401 || outcome.status === 404) {
        throw new ProviderError('invalid_credentials');
      }
      if (!outcome.json) {
        throw new ProviderError('invalid_response');
      }
      const record = outcome.json as Record<string, unknown>;
      if (typeof record.token !== 'string') {
        throw new ProviderError('invalid_response');
      }
      return {
        credentials: { token: record.token },
        expiresAt:
          typeof record.expires_at === 'string'
            ? Date.parse(record.expires_at)
            : ctx.now() + 3_600_000,
      };
    },
  },
  async revoke() {
    return;
  },
  validateMetadata: (raw) => {
    const output: JsonObject = {};
    if (typeof raw.installationId === 'number') {
      output.installationId = raw.installationId;
    }
    return output;
  },
};

interface GithubInstallation {
  id: number;
  login: string;
}

async function fetchInstallation(
  ctx: ConnectResumeCtx,
  installationId: string,
): Promise<GithubInstallation> {
  const appJwt = await appJwtOf(ctx);
  const outcome = requireHttp(
    await ctx.http.send({
      method: 'GET',
      url: `${API}/app/installations/${encodeURIComponent(installationId)}`,
      headers: { ...authHeader(appJwt), accept: 'application/vnd.github+json' },
    }),
  );
  if (outcome.status === 404) {
    throw new ProviderError('not_found');
  }
  if (!outcome.json) {
    throw new ProviderError('invalid_response');
  }
  const record = outcome.json as Record<string, unknown>;
  if (typeof record.id !== 'number') {
    throw new ProviderError('invalid_response');
  }
  const account = record.account as Record<string, unknown> | undefined;
  return {
    id: record.id,
    login: typeof account?.login === 'string' ? account.login : `installation ${record.id}`,
  };
}

async function appJwtOf(ctx: {
  now(): number;
  app: { values: Record<string, unknown> } | null;
  appSecrets: { require(key: string): Promise<string> } | null;
}): Promise<string> {
  const appId = String(ctx.app?.values.appId ?? '');
  if (!appId || !ctx.appSecrets) {
    throw new ProviderError('invalid_credentials');
  }
  const privateKey = await ctx.appSecrets.require('privateKey');
  return signAppJwt({ appId, privateKeyPem: privateKey, now: ctx.now() });
}

function installationIdOf(metadata: JsonObject): number {
  return typeof metadata.installationId === 'number' ? metadata.installationId : 0;
}

function authHeader(token: string): Record<string, string> {
  return { authorization: `Bearer ${token}` };
}
const ICON_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><circle cx="12" cy="12" r="12" fill="#ffffff"/><g transform="translate(12 12) scale(0.66) translate(-12 -12)"><path fill="#181717" d="M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12"/></g></svg>';
export const githubProvider = defineProvider({
  descriptor: {
    id: PROVIDER_ID,
    label: 'GitHub',
    description: 'GitHub Apps and their installations.',
    iconSvg: ICON_SVG,
    iconColor: '#6E7781',
    docsUrl: 'https://docs.github.com/en/apps',
  },
  appKinds: [appKind],
  accountKinds: [accountKind],
});
