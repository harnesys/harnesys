import { test as base, expect, type Page } from '@playwright/test';
import { readE2eState, type E2eState } from './state.ts';
import {
  type E2eStubModelReply,
  type E2eStubModelServer,
  startE2eStubModelServer,
} from './stub-model-provider.ts';

export interface E2eApi {
  readonly state: E2eState;
  headers(orgId?: string): Record<string, string>;
  request<T>(path: string, init?: { method?: string; body?: unknown; orgId?: string }): Promise<T>;
  login(login?: string, password?: string): Promise<{ accessToken: string; refreshToken: string }>;
  createOrg(name: string): Promise<{ orgId: string; name: string }>;
}

export interface E2eStubProviderOptions {
  orgId?: string;
  providerName?: string;
  modelName?: string;
  reply?: E2eStubModelReply;
}

export interface E2eStubProviderInstallation {
  providerId: string;
  modelId: string;
  providerName: string;
  modelName: string;
  stub: E2eStubModelServer;
  modelRef: { provider: string; model: string };
}

export interface E2eStubModels {
  install(options?: E2eStubProviderOptions): Promise<E2eStubProviderInstallation>;
}

function endpoint(state: E2eState, path: string): string {
  if (path.startsWith('http://') || path.startsWith('https://')) {
    return path;
  }
  if (path === '/api' || path.startsWith('/api/')) {
    return `${state.apiUrl}${path}`;
  }
  return `${state.apiUrl}/api${path.startsWith('/') ? path : `/${path}`}`;
}

function createApi(state: E2eState): E2eApi {
  let accessToken = state.accessToken;
  const headers = (orgId?: string): Record<string, string> => ({
    Authorization: `Bearer ${accessToken}`,
    ...(orgId === undefined ? {} : { 'X-Org-Id': orgId }),
  });
  const request = async <T>(
    path: string,
    init: { method?: string; body?: unknown; orgId?: string } = {},
  ): Promise<T> => {
    const response = await fetch(endpoint(state, path), {
      method: init.method ?? 'GET',
      headers: {
        ...headers(init.orgId),
        ...(init.body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
    });
    const text = await response.text();
    if (!response.ok) {
      throw new Error(`E2E API ${init.method ?? 'GET'} ${path} failed (${response.status}): ${text}`);
    }
    return (text.length > 0 ? JSON.parse(text) : undefined) as T;
  };
  const login = async (
    loginValue = state.owner.login,
    password = state.owner.password,
  ): Promise<{ accessToken: string; refreshToken: string }> => {
    const tokens = await request<{ accessToken: string; refreshToken: string }>('/session/login', {
      method: 'POST',
      body: { login: loginValue, password },
    });
    accessToken = tokens.accessToken;
    return tokens;
  };
  return {
    state,
    headers,
    request,
    login,
    async createOrg(name: string) {
      return await request<{ orgId: string; name: string }>('/orgs', {
        method: 'POST',
        body: { name },
      });
    },
  };
}

export interface E2eFixtures {
  e2eState: E2eState;
  api: E2eApi;
  stubModels: E2eStubModels;
  authedPage: Page;
}

export const test = base.extend<E2eFixtures>({
  e2eState: [
    async ({}, use) => {
      await use(readE2eState());
    },
    { scope: 'worker' },
  ],
  api: async ({ e2eState }, use) => {
    await use(createApi(e2eState));
  },
  stubModels: async ({ api, e2eState }, use) => {
    const servers: E2eStubModelServer[] = [];
    await use({
      async install(options = {}) {
        const orgId = options.orgId ?? e2eState.orgId;
        const providerName = options.providerName ?? 'stub';
        const modelName = options.modelName ?? 'stub-model';
        const stub = await startE2eStubModelServer({
          model: modelName,
          ...(options.reply === undefined ? {} : { reply: options.reply }),
        });
        servers.push(stub);
        const provider = await api.request<{ id: string; name: string }>(
          `/orgs/${orgId}/providers`,
          {
            method: 'POST',
            orgId,
            body: {
              name: providerName,
              driver: 'openai-compatible',
              apiUrl: stub.baseUrl,
              apiKey: 'stub-api-key',
              enabled: true,
            },
          },
        );
        const model = await api.request<{ id: string; name: string }>(
          `/orgs/${orgId}/providers/${provider.id}/models`,
          {
            method: 'POST',
            orgId,
            body: { name: modelName, kind: 'chat' },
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
      },
    });
    while (servers.length > 0) {
      await servers.pop()?.close();
    }
  },
  authedPage: async ({ browser, e2eState }, use) => {
    const context = await browser.newContext({ baseURL: e2eState.uiUrl });
    const loginRes = await context.request.post('/api/session/web/login', {
      data: {
        login: e2eState.owner.login,
        password: e2eState.owner.password,
      },
    });
    if (!loginRes.ok()) {
      const body = await loginRes.text();
      await context.close();
      throw new Error(`E2E web cookie login failed (${loginRes.status()}): ${body}`);
    }
    await context.addInitScript(
      ({ orgId }) => {
        try {
          // The first-run product tour would block clicks in unrelated flows.
          window.localStorage.setItem(
            'harnesys.tour.v1',
            JSON.stringify({ completedOrgIds: [orgId] }),
          );
        } catch {
          // localStorage is not available on non-page origins
        }
      },
      { orgId: e2eState.orgId },
    );
    const page = await context.newPage();
    await use(page);
    await context.close();
  },
});

export { expect };
export type { E2eState };
