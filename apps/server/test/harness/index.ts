import 'reflect-metadata';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { Brix, type BrixApp } from '@harnesys/brix';
import { AppModule } from '../../src/app/app.module.ts';
import { InitOwnerUseCase } from '../../src/app/application/identity/init-owner.use-case.ts';
import { OwnerAlreadyInitializedException } from '../../src/app/domain/identity/identity.error.ts';
import { HostFsLayoutPort } from '../../src/app/domain/machine/host-fs-layout.port.ts';
import { SkillsTierCachePort } from '../../src/app/domain/skills/skills-tier-cache.port.ts';
import { seedSystemSkills } from '../../src/app/infra/skills/system-skills-seed.ts';
import { APP_VERSION, bundledAssetsRoot } from '../../src/const.ts';
import { type AppConfig, AppConfigSchema } from '../../src/config.schema.ts';
import {
  type StubModelReply,
  type StubModelServer,
  startStubModelServer,
} from './stub-model-provider.ts';

export {
  startStubModelServer,
  type StubModelReply,
  type StubModelRequest,
  type StubModelServer,
  type StubModelServerOptions,
  type StubToolCall,
} from './stub-model-provider.ts';

export interface TestOwnerCredentials {
  login: string;
  name: string;
  password: string;
}

export interface TestServerOptions {
  home?: string;
  listen?: boolean;
  storage?: { mode?: string; databaseUrl?: string };
  owner?: Partial<TestOwnerCredentials>;
  keepHome?: boolean;
  /** Seed bundled system skills into the test home, like `main.ts` does. Defaults to true. */
  seedSystemSkills?: boolean;
}

export interface AuthSession {
  accessToken: string;
  accessExpiresAt: string;
  refreshToken: string;
  refreshExpiresAt: string;
  headers: Record<string, string>;
}

export interface TestOrg {
  orgId: string;
  name: string;
  description?: string;
  role?: string;
}

export interface StubProviderOptions {
  orgId: string;
  auth: AuthSession;
  providerName?: string;
  modelName?: string;
  reply?: StubModelReply;
  /** Context window stored in model metadata. Defaults to 128000 so agent steps can run. */
  contextLength?: number;
}

export interface StubProviderInstallation {
  providerId: string;
  modelId: string;
  providerName: string;
  modelName: string;
  stub: StubModelServer;
  modelRef: { provider: string; model: string };
}

export interface ApiRequestOptions {
  method?: string;
  headers?: Record<string, string>;
  body?: unknown;
  expectedStatus?: number;
}

export interface TestServer {
  readonly app: BrixApp<AppConfig>;
  readonly home: string;
  readonly baseUrl: string;
  readonly owner: TestOwnerCredentials;
  request(path: string, init?: RequestInit): Promise<Response>;
  api<T>(path: string, options?: ApiRequestOptions): Promise<T>;
  login(input?: Partial<Pick<TestOwnerCredentials, 'login' | 'password'>>): Promise<AuthSession>;
  createOrg(auth: AuthSession, name?: string): Promise<TestOrg>;
  installStubModelProvider(options: StubProviderOptions): Promise<StubProviderInstallation>;
  close(): Promise<void>;
}

export function orgHeaders(auth: AuthSession, orgId: string): Record<string, string> {
  return {
    ...auth.headers,
    'x-org-id': orgId,
  };
}

function apiUrl(baseUrl: string, path: string): string {
  if (path.startsWith('http://') || path.startsWith('https://')) {
    return path;
  }
  if (path === '/api' || path.startsWith('/api/')) {
    return `${baseUrl}${path}`;
  }
  const suffix = path.startsWith('/') ? path : `/${path}`;
  return `${baseUrl}/api${suffix}`;
}

function normalizedHeaders(init: RequestInit | undefined, body: unknown): Headers {
  const headers = new Headers(init?.headers);
  if (body !== undefined && !headers.has('content-type')) {
    headers.set('content-type', 'application/json');
  }
  return headers;
}

function errorMessageOfBody(text: string): string {
  return text.length > 0 ? text : '<empty body>';
}

export async function startTestServer(options: TestServerOptions = {}): Promise<TestServer> {
  const createdHome = options.home === undefined;
  const home = options.home ?? mkdtempSync(join(tmpdir(), 'harnesys-db-harness-'));
  mkdirSync(home, { recursive: true });
  const addonsDir = join(home, 'add-ons');
  mkdirSync(addonsDir, { recursive: true });

  const previousEnv = {
    HARNESYS_HOME: process.env.HARNESYS_HOME,
    HARNESYS_ADDONS_DIR: process.env.HARNESYS_ADDONS_DIR,
    HARNESYS_BUNDLED_ASSETS: process.env.HARNESYS_BUNDLED_ASSETS,
    NODE_ENV: process.env.NODE_ENV,
  };
  process.env.HARNESYS_HOME = home;
  process.env.HARNESYS_ADDONS_DIR = addonsDir;
  process.env.HARNESYS_BUNDLED_ASSETS = resolve(import.meta.dir, '../../assets');
  process.env.NODE_ENV = 'test';

  const owner: TestOwnerCredentials = {
    login: options.owner?.login ?? 'owner',
    name: options.owner?.name ?? 'Owner',
    password: options.owner?.password ?? 'test-owner-password',
  };

  const storage = {
    mode: options.storage?.mode ?? 'sqlite',
    databaseUrl: options.storage?.databaseUrl ?? '',
  };
  const config = AppConfigSchema.parse({
    environment: 'test',
    server: {
      host: '127.0.0.1',
      port: 47474,
      api: { prefix: 'api', version: null },
    },
    app: { name: 'Harnesys', version: 'test' },
    harnesys: {
      home,
      masterKey: '',
      publicUrl: '',
      previewSubdomainPrefix: 'preview',
      push: { subject: 'mailto:test@localhost', publicKey: '', privateKey: '' },
    },
    storage,
  });

  const restoreEnvironment = (): void => {
    for (const [key, value] of Object.entries(previousEnv)) {
      if (value === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = value;
      }
    }
  };
  const removeCreatedHome = (): void => {
    if (createdHome && options.keepHome !== true) {
      rmSync(home, { recursive: true, force: true });
    }
  };

  const app = Brix.create<AppConfig>(AppModule.forRoot(), {
    config: { schema: AppConfigSchema, preloadedConfig: config },
  });
  try {
    await app.init();
    if (options.seedSystemSkills !== false) {
      const layout = app.container.resolve<HostFsLayoutPort>(HostFsLayoutPort);
      seedSystemSkills({
        bundledRoot: bundledAssetsRoot(),
        targetDir: layout.systemSkillsDir(),
        appVersion: APP_VERSION,
      });
      app.container.resolve<SkillsTierCachePort>(SkillsTierCachePort).invalidate();
    }
    try {
      await app.container.resolve<InitOwnerUseCase>(InitOwnerUseCase).execute({
        login: owner.login,
        name: owner.name,
        password: owner.password,
      });
    } catch (error) {
      if (!(error instanceof OwnerAlreadyInitializedException)) {
        throw error;
      }
    }
  } catch (error) {
    try {
      await app.close();
    } catch {
      // best-effort cleanup when startup fails
    }
    restoreEnvironment();
    removeCreatedHome();
    throw error;
  }

  const cleanups: Array<() => void | Promise<void>> = [];
  const handler = app.getHandler();
  let baseUrl = 'http://test.local';
  if (options.listen === true) {
    const server = await app.serve({ port: 0, hostname: '127.0.0.1', signals: [] });
    baseUrl = `http://127.0.0.1:${server.port}`;
  }
  const send = options.listen === true ? (request: Request) => fetch(request) : handler;

  const request: TestServer['request'] = async (path, init) => {
    const url = apiUrl(baseUrl, path);
    const bodyText =
      init?.body !== undefined && typeof init.body !== 'string' && !(init.body instanceof Uint8Array)
        ? JSON.stringify(init.body)
        : init?.body;
    const headers = normalizedHeaders(init, init?.body);
    const req = new Request(url, {
      method: init?.method,
      headers,
      body: bodyText ?? null,
      ...(init?.signal === undefined ? {} : { signal: init.signal }),
    });
    return await send(req);
  };

  const api = async <T>(path: string, requestOptions: ApiRequestOptions = {}): Promise<T> => {
    const hasBody = requestOptions.body !== undefined;
    const jsonBody = hasBody && typeof requestOptions.body !== 'string' &&
      !(requestOptions.body instanceof Uint8Array);
    const body: RequestInit['body'] = hasBody
      ? jsonBody
        ? JSON.stringify(requestOptions.body)
        : (requestOptions.body as RequestInit['body'])
      : undefined;
    const init: RequestInit = {
      ...(requestOptions.method === undefined ? {} : { method: requestOptions.method }),
      headers: {
        ...(jsonBody ? { 'content-type': 'application/json' } : {}),
        ...(requestOptions.headers ?? {}),
      },
      ...(body === undefined ? {} : { body }),
    };
    const response = await request(path, init);
    const text = await response.text();
    if (
      !response.ok ||
      (requestOptions.expectedStatus !== undefined &&
        response.status !== requestOptions.expectedStatus)
    ) {
      throw new Error(
        `API ${init.method ?? 'GET'} ${path} failed with ${response.status}: ${errorMessageOfBody(text)}`,
      );
    }
    return (text.length > 0 ? JSON.parse(text) : undefined) as T;
  };

  const login: TestServer['login'] = async (input) => {
    const body = await api<{
      accessToken: string;
      accessExpiresAt: string;
      refreshToken: string;
      refreshExpiresAt: string;
    }>('/session/login', {
      method: 'POST',
      body: {
        login: input?.login ?? owner.login,
        password: input?.password ?? owner.password,
      },
    });
    return {
      ...body,
      headers: { Authorization: `Bearer ${body.accessToken}` },
    };
  };

  const createOrg: TestServer['createOrg'] = async (auth, name = 'Test Org') => {
    return await api<TestOrg>('/orgs', {
      method: 'POST',
      headers: auth.headers,
      body: { name },
    });
  };

  const installStubModelProvider: TestServer['installStubModelProvider'] = async (
    providerOptions,
  ) => {
    const providerName = providerOptions.providerName ?? 'stub';
    const modelName = providerOptions.modelName ?? 'stub-model';
    const stub = startStubModelServer({
      model: modelName,
      ...(providerOptions.reply === undefined ? {} : { reply: providerOptions.reply }),
    });
    cleanups.push(() => stub.close());
    const headers = orgHeaders(providerOptions.auth, providerOptions.orgId);
    const provider = await api<{ id: string; name: string }>(
      `/orgs/${providerOptions.orgId}/providers`,
      {
        method: 'POST',
        headers,
        body: {
          name: providerName,
          driver: 'openai-compatible',
          apiUrl: stub.baseUrl,
          apiKey: 'stub-api-key',
          enabled: true,
        },
      },
    );
    const model = await api<{ id: string; name: string }>(
      `/orgs/${providerOptions.orgId}/providers/${provider.id}/models`,
      {
        method: 'POST',
        headers,
        body: {
          name: modelName,
          kind: 'chat',
          metadata: { context_length: providerOptions.contextLength ?? 128000 },
        },
      },
    );
    return {
      providerId: provider.id,
      modelId: model.id,
      providerName,
      modelName,
      stub,
      modelRef: { provider: providerName, model: modelName },
    };
  };

  let closed = false;
  const close: TestServer['close'] = async () => {
    if (closed) {
      return;
    }
    closed = true;
    while (cleanups.length > 0) {
      const cleanup = cleanups.pop();
      try {
        await cleanup?.();
      } catch {
        // best-effort cleanup for test stubs
      }
    }
    try {
      await app.close();
    } finally {
      restoreEnvironment();
      removeCreatedHome();
    }
  };

  return {
    app,
    home,
    baseUrl,
    owner,
    request,
    api,
    login,
    createOrg,
    installStubModelProvider,
    close,
  };
}
