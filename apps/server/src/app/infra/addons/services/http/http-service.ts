import { Inject, Injectable, Logger } from '@harnesys/brix';
import { AddonError } from '@harnesys/sdk';
import { ResponseTooLargeError, readBoundedBytes } from 'harnesys';
import { AccountsFacadePort } from '../../../../application/apps/accounts-facade.port.ts';
import type {
  HostCallContext,
  HostMethodSpec,
  HostServiceModule,
} from '../../../../domain/addons/host-service.ts';
import { DEFAULT_MAX_REDIRECTS } from '../../../http/egress-guard.ts';
import { PermissionEngine } from '../../dispatcher/permission-engine.ts';
import { resolveBoundAccountId } from '../account-binding.ts';
import { serviceMethod } from '../method.ts';
import { BindingsReader } from '../sinks.ts';
import { type AddonEgressOptions, resolveAddonEgress } from './addon-egress.ts';
import { AddonHttpFetchPort } from './addon-fetch.port.ts';

const MAX_RESPONSE_BYTES = 8 * 1024 * 1024;
const HTTP_LIMITS = { timeoutMs: 30000, maxResultKb: 8192 };
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

interface HttpAuthRequest {
  connection: string;
  accountId?: string;
  scheme: 'bearer' | 'basic' | 'header' | 'path';
  credentialKey?: string;
  header?: string;
  placeholder?: string;
}

type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' | 'HEAD';

interface HttpFetchParams {
  url: string;
  method?: HttpMethod;
  headers?: Record<string, string>;
  body?: string;
  bodyBase64?: string;
  responseEncoding?: 'text' | 'base64';
  auth?: HttpAuthRequest;
}

@Injectable()
export class HttpHostService implements HostServiceModule {
  readonly namespace = 'http';
  readonly methods: readonly HostMethodSpec[];
  private readonly logger: Logger;

  constructor(
    private readonly accounts: AccountsFacadePort,
    private readonly bindings: BindingsReader,
    private readonly engine: PermissionEngine,
    private readonly fetcher: AddonHttpFetchPort,
    @Inject(Logger) logger: Logger,
  ) {
    this.logger = logger.child('addon-http');
    this.methods = [
      serviceMethod('http.fetch', HTTP_LIMITS, (ctx, params) => this.fetch(ctx, params)),
    ];
  }

  private async fetch(
    ctx: HostCallContext,
    params: HttpFetchParams,
  ): Promise<{
    status: number;
    headers: Record<string, string>;
    body: string | null;
    bodyBase64?: string;
  }> {
    const initialUrl =
      params.auth?.scheme === 'path'
        ? await this.urlWithPathCredential(ctx, params.url, params.auth)
        : new URL(params.url);
    const authHeader =
      params.auth && params.auth.scheme !== 'path'
        ? await this.buildAuthHeader(ctx, params.auth)
        : null;
    const initialHeaders: Record<string, string> = { ...(params.headers ?? {}) };
    if (authHeader) {
      initialHeaders.authorization = authHeader.value;
    }
    const response = await this.executeWithRedirects(ctx, {
      url: initialUrl,
      method: params.method ?? 'GET',
      headers: initialHeaders,
      body: requestBody(params),
    });
    await this.reportAuthFailure(ctx, params.auth, response.status);
    const bytes = await readAddonResponseBytes(response);
    return formatAddonHttpResponse(response, bytes, params.responseEncoding);
  }

  private async executeWithRedirects(
    ctx: HostCallContext,
    initial: {
      url: URL;
      method: HttpMethod;
      headers: Record<string, string>;
      body: string | Uint8Array | undefined;
    },
  ): Promise<Response> {
    const allowedHosts = this.allowedHosts(ctx);
    const egressOptions = this.egressOptions(ctx);
    let currentUrl = initial.url;
    let addresses = await this.checkEgress(currentUrl, allowedHosts, egressOptions);
    let headers = initial.headers;
    let method = initial.method;
    let body = initial.body;

    for (let hop = 0; hop <= DEFAULT_MAX_REDIRECTS; hop += 1) {
      const response = await this.fetcher.fetch(
        currentUrl,
        { method, headers, body, signal: ctx.signal, redirect: 'manual' },
        addresses,
      );
      const location = addonRedirectLocationOf(response);
      if (location === null) {
        return response;
      }
      await response.body?.cancel().catch(() => undefined);
      if (hop === DEFAULT_MAX_REDIRECTS) {
        throw new AddonError('invalid_response', {
          detail: `too many redirects (max ${DEFAULT_MAX_REDIRECTS})`,
        });
      }
      const nextUrl = new URL(location, currentUrl);
      addresses = await this.checkEgress(nextUrl, allowedHosts, egressOptions);
      if (nextUrl.origin !== currentUrl.origin) {
        headers = stripSensitiveHeaders(headers);
      }
      if (shouldSwitchRedirectToGet(response.status, method)) {
        method = 'GET';
        body = undefined;
      }
      currentUrl = nextUrl;
    }
    throw new AddonError('invalid_response', {
      detail: `too many redirects (max ${DEFAULT_MAX_REDIRECTS})`,
    });
  }

  protected checkEgress(
    url: URL,
    allowedHosts: readonly string[] | null,
    options: AddonEgressOptions = {},
  ): Promise<string[]> {
    return resolveAddonEgress(url, allowedHosts, options);
  }

  private allowedHosts(ctx: HostCallContext): readonly string[] | null {
    const hosts = this.engine.scopeOf(ctx.grants, 'http.fetch')?.hosts;
    return Array.isArray(hosts) ? hosts.map(String) : null;
  }

  private egressOptions(ctx: HostCallContext): AddonEgressOptions {
    const allowHttp = this.engine.scopeOf(ctx.grants, 'http.fetch')?.allowHttp;
    return { allowHttp: allowHttp === true };
  }

  private async credentialsOf(
    ctx: HostCallContext,
    auth: HttpAuthRequest,
  ): Promise<Record<string, string>> {
    if (!this.engine.grantsCover(ctx.grants, 'accounts.use', { connections: [auth.connection] })) {
      throw new AddonError('permission_denied', {
        detail: `permission 'accounts.use' covering connection '${auth.connection}' is required for http.fetch auth`,
      });
    }
    const rows = await this.bindings.accountsFor(ctx.orgId, ctx.addonId, auth.connection);
    const accountId = resolveBoundAccountId(rows, auth.accountId);
    const { credentials } = await this.accounts.access(ctx.orgId, accountId);
    return credentials;
  }

  private async buildAuthHeader(
    ctx: HostCallContext,
    auth: HttpAuthRequest,
  ): Promise<{ value: string }> {
    const credentials = await this.credentialsOf(ctx, auth);
    switch (auth.scheme) {
      case 'bearer':
        return { value: `Bearer ${pickCredential(credentials, auth.credentialKey ?? 'token')}` };
      case 'basic': {
        const user = pickCredential(credentials, auth.credentialKey ?? 'username');
        const password = pickCredential(credentials, 'password');
        return { value: `Basic ${Buffer.from(`${user}:${password}`).toString('base64')}` };
      }
      case 'header': {
        const name = auth.header ?? auth.credentialKey;
        if (!name) {
          throw new AddonError('invalid_params', {
            detail: 'auth.header or auth.credentialKey is required',
          });
        }
        return { value: pickCredential(credentials, auth.credentialKey ?? name) };
      }
      case 'path':
        throw new AddonError('invalid_params', {
          detail: 'scheme path injects the credential into the URL and sends no header',
        });
    }
  }

  private async urlWithPathCredential(
    ctx: HostCallContext,
    rawUrl: string,
    auth: HttpAuthRequest,
  ): Promise<URL> {
    const placeholder = auth.placeholder ?? '{token}';
    if (!rawUrl.includes(placeholder)) {
      throw new AddonError('invalid_params', {
        detail: `url does not contain the auth placeholder '${placeholder}'`,
      });
    }
    const credentials = await this.credentialsOf(ctx, auth);
    const credential = pickCredential(credentials, auth.credentialKey ?? 'token');
    assertPathCredential(credential);
    return new URL(rawUrl.replaceAll(placeholder, credential));
  }

  private async reportAuthFailure(
    ctx: HostCallContext,
    auth: HttpAuthRequest | undefined,
    status: number,
  ): Promise<void> {
    if (!auth || (status !== 401 && status !== 403)) {
      return;
    }
    try {
      const rows = await this.bindings.accountsFor(ctx.orgId, ctx.addonId, auth.connection);
      const accountId = resolveBoundAccountId(rows, auth.accountId);
      await this.accounts.report(
        ctx.orgId,
        accountId,
        status === 401 ? 'invalid_credentials' : 'denied',
      );
    } catch (_error) {
      this.logger.warn(
        { addonId: ctx.addonId, status },
        'failed to report auth failure to accounts',
      );
    }
  }
}

const PATH_CREDENTIAL = /^[A-Za-z0-9._~:-]+$/;

function assertPathCredential(value: string): void {
  if (!PATH_CREDENTIAL.test(value)) {
    throw new AddonError('invalid_params', {
      detail: 'credential contains characters that are not safe in a URL path',
    });
  }
}

function addonRedirectLocationOf(response: Response): string | null {
  if (!REDIRECT_STATUSES.has(response.status)) {
    return null;
  }
  const location = response.headers.get('location');
  return location !== null && location.trim() !== '' ? location : null;
}

function shouldSwitchRedirectToGet(status: number, method: HttpMethod): boolean {
  return status === 303 || ((status === 301 || status === 302) && method === 'POST');
}

async function readAddonResponseBytes(response: Response): Promise<Uint8Array> {
  try {
    return await readBoundedBytes(response, MAX_RESPONSE_BYTES);
  } catch (error) {
    if (error instanceof ResponseTooLargeError) {
      throw new AddonError('invalid_response', { detail: 'response exceeds 8 MiB' });
    }
    throw error;
  }
}

function formatAddonHttpResponse(
  response: Response,
  bytes: Uint8Array,
  encoding: 'text' | 'base64' | undefined,
): {
  status: number;
  headers: Record<string, string>;
  body: string | null;
  bodyBase64?: string;
} {
  const headers = Object.fromEntries(response.headers.entries());
  if (encoding === 'base64') {
    return {
      status: response.status,
      headers,
      body: null,
      bodyBase64: bytes.byteLength === 0 ? '' : Buffer.from(bytes).toString('base64'),
    };
  }
  return {
    status: response.status,
    headers,
    body: bytes.byteLength === 0 ? null : new TextDecoder().decode(bytes),
  };
}

function stripSensitiveHeaders(headers: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(headers)) {
    const lower = key.toLowerCase();
    if (lower === 'authorization' || lower === 'cookie' || lower === 'proxy-authorization') {
      continue;
    }
    out[key] = value;
  }
  return out;
}

function requestBody(params: HttpFetchParams): string | Uint8Array | undefined {
  if (params.bodyBase64 !== undefined) {
    return Uint8Array.from(Buffer.from(params.bodyBase64, 'base64'));
  }
  return params.body;
}

function pickCredential(credentials: Record<string, string>, key: string): string {
  const value = credentials[key];
  if (value === undefined || value === '') {
    throw new AddonError('account_failed', {
      detail: `credential '${key}' is missing`,
      accountCode: 'invalid_credentials',
    });
  }
  return value;
}
