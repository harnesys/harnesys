import { ProviderError } from '../../../../domain/apps/errors.ts';
import type {
  AccountConnectResult,
  AccountKindModule,
  AppKindModule,
  ConnectHandler,
  ProviderHttp,
} from '../../../../domain/apps/provider-module.ts';
import type { JsonObject } from '../../../../domain/apps/records.ts';
import { defineProvider } from '../_kit/define.ts';
import { requireHttp } from '../_kit/http-classify.ts';
import { buildAuthorizeUrl, exchangeCode, refreshAccessToken } from '../_kit/oauth2.ts';
import { createPkce } from '../_kit/pkce.ts';
import { toProviderScopes } from '../_kit/scopes.ts';

const PROVIDER_ID = 'google';
const OAUTH = {
  authorizeUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
  tokenUrl: 'https://oauth2.googleapis.com/token',
  revokeUrl: 'https://oauth2.googleapis.com/revoke',
};

const SCOPE_MAP: Record<string, string> = {
  openid: 'openid',
  email: 'email',
  profile: 'profile',
  'gmail-readonly': 'https://www.googleapis.com/auth/gmail.readonly',
  'gmail-send': 'https://www.googleapis.com/auth/gmail.send',
  'gmail-modify': 'https://www.googleapis.com/auth/gmail.modify',
  calendar: 'https://www.googleapis.com/auth/calendar',
  drive: 'https://www.googleapis.com/auth/drive',
  youtube: 'https://www.googleapis.com/auth/youtube',
  'youtube-upload': 'https://www.googleapis.com/auth/youtube.upload',
  'youtube-manage': 'https://www.googleapis.com/auth/youtube.force-ssl',
  'yt-analytics': 'https://www.googleapis.com/auth/yt-analytics.readonly',
  spreadsheets: 'https://www.googleapis.com/auth/spreadsheets',
  documents: 'https://www.googleapis.com/auth/documents',
  webmasters: 'https://www.googleapis.com/auth/webmasters.readonly',
};

const SCOPES = [
  { key: 'openid', label: 'OpenID', description: 'Sign-in identity token' },
  { key: 'email', label: 'Email address', description: 'Primary email address' },
  { key: 'profile', label: 'Profile', description: 'Name and picture' },
  { key: 'gmail-readonly', label: 'Gmail (read)', description: 'Read messages and threads' },
  { key: 'gmail-send', label: 'Gmail (send)', description: 'Send mail from the account' },
  {
    key: 'gmail-modify',
    label: 'Gmail (modify)',
    description: 'Move messages to Trash and permanently delete them',
  },
  { key: 'calendar', label: 'Calendar', description: 'Read and write calendars' },
  { key: 'drive', label: 'Drive', description: 'Files in Google Drive' },
  { key: 'youtube', label: 'YouTube', description: 'YouTube channel data' },
  { key: 'youtube-upload', label: 'YouTube (upload)', description: 'Upload videos' },
  {
    key: 'youtube-manage',
    label: 'YouTube (manage)',
    description: 'Manage playlists, comments and video settings',
  },
  { key: 'yt-analytics', label: 'YouTube Analytics', description: 'Read channel analytics' },
  { key: 'spreadsheets', label: 'Sheets', description: 'Read and write spreadsheets' },
  { key: 'documents', label: 'Docs', description: 'Read and edit documents' },
  { key: 'webmasters', label: 'Search Console', description: 'Read Search Console data' },
];

const appKind: AppKindModule = {
  descriptor: {
    kind: `${PROVIDER_ID}-oauth-client`,
    provider: PROVIDER_ID,
    label: 'Google OAuth client',
    description:
      'OAuth client of a Google Cloud project. Every Google account connects through it.',
    fields: [
      {
        key: 'clientId',
        label: 'Client ID',
        type: 'text',
        required: true,
        placeholder: '1234567890-abc.apps.googleusercontent.com',
      },
      {
        key: 'clientSecret',
        label: 'Client secret',
        type: 'secret',
        required: true,
      },
      {
        key: 'projectId',
        label: 'Project ID',
        type: 'text',
        required: false,
        editable: true,
        help: 'Shown for operators; not used by the OAuth flow.',
      },
    ],
    help: {
      steps: [
        'Open Google Cloud Console and create or select a project.',
        'Enable the APIs the addon needs (Gmail, Calendar, Drive).',
        'Configure the OAuth consent screen with the scopes you plan to request.',
        'Create an OAuth client of type Web application and register the redirect URI below.',
        'Paste the client ID and client secret here.',
      ],
      consoleUrl: 'https://console.cloud.google.com/apis/credentials',
    },
    endpoints: ['redirectUri'],
  },
  secrets: ['clientSecret'],
  egress: {
    hosts: ['oauth2.googleapis.com', 'www.googleapis.com', 'accounts.google.com'],
  },
  validateMetadata: (raw) => pick(raw, ['projectId']),
};

const connect: ConnectHandler<AccountConnectResult> = {
  async start(ctx) {
    const clientId = String(ctx.app?.values.clientId ?? '');
    if (!clientId) {
      throw new ProviderError('invalid_credentials');
    }
    const pkce = createPkce();
    const url = buildAuthorizeUrl({
      endpoints: OAUTH,
      clientId,
      redirectUri: ctx.urls.redirectUri,
      scopes: toProviderScopes(ctx.scopes, SCOPE_MAP),
      state: ctx.state,
      codeChallenge: pkce.challenge,
      extra: { access_type: 'offline', prompt: 'consent', include_granted_scopes: 'true' },
    });
    return {
      type: 'wait',
      launch: { kind: 'redirect', url },
      state: { verifier: pkce.verifier, scopes: ctx.scopes },
      ttlSec: 600,
    };
  },
  async resume(ctx) {
    const code = ctx.params.code;
    if (!code) {
      throw new ProviderError(ctx.params.error === 'access_denied' ? 'denied' : 'invalid_input');
    }
    const clientId = String(ctx.app?.values.clientId ?? '');
    if (!ctx.appSecrets) {
      throw new ProviderError('invalid_credentials');
    }
    const clientSecret = await ctx.appSecrets.require('clientSecret');
    const verifier = typeof ctx.sessionState.verifier === 'string' ? ctx.sessionState.verifier : '';
    const token = await exchangeCode(
      ctx.http,
      {
        endpoints: OAUTH,
        clientId,
        clientSecret,
        code,
        redirectUri: ctx.urls.redirectUri,
        codeVerifier: verifier,
      },
      ctx.now(),
    );
    const profile = await fetchProfile(ctx.http, token.accessToken);
    const granted = Array.isArray(ctx.sessionState.scopes)
      ? ctx.sessionState.scopes.filter((scope): scope is string => typeof scope === 'string')
      : [];
    const partition = granted.includes('youtube') ? 'youtube' : '';
    if (!token.refreshToken && !ctx.existing?.secretFields.includes('refreshToken')) {
      throw new ProviderError('invalid_response');
    }
    const secrets: Record<string, string> = { accessToken: token.accessToken };
    if (token.refreshToken) {
      secrets.refreshToken = token.refreshToken;
    }
    return {
      type: 'done',
      result: {
        externalAccountId: profile.id,
        label: profile.email || profile.name || profile.id,
        partition,
        scopes: granted,
        secrets,
        expiresAt: token.expiresAt,
        metadata: { email: profile.email },
      },
    };
  },
};

const accountKind: AccountKindModule = {
  descriptor: {
    kind: `${PROVIDER_ID}-account`,
    provider: PROVIDER_ID,
    label: 'Google account',
    description:
      'Google account authorized through the workspace OAuth client. YouTube grants are kept apart from Workspace grants.',
    requiresApp: [`${PROVIDER_ID}-oauth-client`],
    inputs: [],
    scopes: {
      options: SCOPES,
      defaults: ['openid', 'email', 'profile'],
    },
    access: { source: 'stored', keys: ['accessToken'] },
    endpoints: [],
  },
  secrets: ['accessToken', 'refreshToken'],
  egress: {
    hosts: ['oauth2.googleapis.com', 'www.googleapis.com'],
  },
  connect,
  async verify(ctx) {
    const profile = await fetchProfile(ctx.http, ctx.credentials.accessToken ?? '');
    return {
      identity: { externalAccountId: profile.id, label: profile.email },
      metadata: { email: profile.email },
    };
  },
  access: {
    async resolve(ctx) {
      const refreshToken = await ctx.stored.get('refreshToken');
      const clientId = String(ctx.app?.values.clientId ?? '');
      if (!refreshToken || !clientId || !ctx.appSecrets) {
        throw new ProviderError('invalid_credentials');
      }
      const clientSecret = await ctx.appSecrets.require('clientSecret');
      const token = await refreshAccessToken(
        ctx.http,
        { endpoints: OAUTH, clientId, clientSecret, refreshToken },
        ctx.now(),
      );
      return {
        credentials: { accessToken: token.accessToken },
        expiresAt: token.expiresAt,
        persist: {
          secrets: {
            accessToken: token.accessToken,
            ...(token.refreshToken ? { refreshToken: token.refreshToken } : {}),
          },
        },
      };
    },
  },
  async revoke(ctx) {
    const refreshToken = await ctx.stored.get('refreshToken');
    if (!refreshToken) {
      return;
    }
    await ctx.http.send({
      method: 'POST',
      url: `${OAUTH.revokeUrl}?token=${encodeURIComponent(refreshToken)}`,
    });
  },
  validateMetadata: (raw) => pick(raw, ['email']),
};

interface GoogleProfile {
  id: string;
  email: string;
  name: string;
}

async function fetchProfile(http: ProviderHttp, accessToken: string): Promise<GoogleProfile> {
  const outcome = requireHttp(
    await http.send({
      method: 'GET',
      url: 'https://www.googleapis.com/oauth2/v2/userinfo',
      headers: { authorization: `Bearer ${accessToken}` },
    }),
  );
  if (outcome.status < 200 || outcome.status >= 300 || !outcome.json) {
    throw new ProviderError(outcome.status === 401 ? 'invalid_credentials' : 'invalid_response');
  }
  const record = outcome.json as Record<string, unknown>;
  if (typeof record.id !== 'string') {
    throw new ProviderError('invalid_response');
  }
  return {
    id: record.id,
    email: typeof record.email === 'string' ? record.email : '',
    name: typeof record.name === 'string' ? record.name : '',
  };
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
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M23 12.245c0-.905-.075-1.565-.236-2.25h-10.54v4.083h6.186c-.124 1.014-.797 2.542-2.294 3.569l-.021.136 3.332 2.53.23.022C21.779 18.417 23 15.593 23 12.245z" fill="#4285F4"></path><path d="M12.225 23c3.03 0 5.574-.978 7.433-2.665l-3.542-2.688c-.948.648-2.22 1.1-3.891 1.1a6.745 6.745 0 01-6.386-4.572l-.132.011-3.465 2.628-.045.124C4.043 20.531 7.835 23 12.225 23z" fill="#34A853"></path><path d="M5.84 14.175A6.65 6.65 0 015.463 12c0-.758.138-1.491.361-2.175l-.006-.147-3.508-2.67-.115.054A10.831 10.831 0 001 12c0 1.772.436 3.447 1.197 4.938l3.642-2.763z" fill="#FBBC05"></path><path d="M12.225 5.253c2.108 0 3.529.892 4.34 1.638l3.167-3.031C17.787 2.088 15.255 1 12.225 1 7.834 1 4.043 3.469 2.197 7.062l3.63 2.763a6.77 6.77 0 016.398-4.572z" fill="#EB4335"></path></svg>';
export const googleProvider = defineProvider({
  descriptor: {
    id: PROVIDER_ID,
    label: 'Google',
    description: 'Google Workspace and consumer accounts through OAuth 2.0.',
    iconSvg: ICON_SVG,
    iconColor: '#4285F4',
    docsUrl: 'https://developers.google.com/identity/protocols/oauth2',
  },
  appKinds: [appKind],
  accountKinds: [accountKind],
});
