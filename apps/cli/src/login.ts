import { fail, harnesysHome } from './paths.ts';
import { promptLine, promptSecret } from './prompt.ts';
import { failHttp, refreshCookieValue } from './session-client.ts';
import { sessionPath, writeSession } from './session-store.ts';

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

export function isInsecureRemoteLoginUrl(relayUrl: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(relayUrl);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'http:') {
    return false;
  }
  return !LOOPBACK_HOSTS.has(parsed.hostname.toLowerCase());
}

export async function commandLogin(options: { relayUrl?: string }): Promise<void> {
  const relayUrl = (options.relayUrl ?? '').trim().replace(/\/+$/, '');
  if (!/^https?:\/\//.test(relayUrl)) {
    fail(
      `login requires a relayUrl starting with http:// or https://, got "${options.relayUrl ?? ''}"`,
    );
  }
  if (isInsecureRemoteLoginUrl(relayUrl)) {
    process.stderr.write(
      `harnesys: warning: logging in over unencrypted http:// (${relayUrl}); credentials will be transmitted in cleartext. Use https:// for non-loopback servers.\n`,
    );
  }
  const login = (await promptLine('login: ')).trim();
  if (!login) {
    fail('login must not be empty');
  }
  const password = await promptSecret('password: ');
  if (!password) {
    fail('password must not be empty');
  }
  const exchanged = await exchangePasswordLogin({ relayUrl, login, password });
  writeSession(harnesysHome(), {
    relayUrl,
    accessToken: exchanged.accessToken,
    accessExpiresAt: exchanged.accessExpiresAt,
    refreshToken: exchanged.refreshToken,
  });
  process.stdout.write(`logged in as ${login} at ${relayUrl}\n`);
  process.stdout.write(
    `session saved to ${sessionPath(harnesysHome())} (access expires at ${exchanged.accessExpiresAt})\n`,
  );
}

interface LoginExchange {
  accessToken: string;
  accessExpiresAt: string;
  refreshToken: string;
}

async function postSession(relayUrl: string, path: string, body: unknown): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(`${relayUrl}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    fail(`relay is not reachable at ${relayUrl}`);
  }
  if (!response.ok) {
    return await failHttp('login failed', response);
  }
  return response;
}

async function exchangePasswordLogin(input: {
  relayUrl: string;
  login: string;
  password: string;
}): Promise<LoginExchange> {
  let response = await postSession(input.relayUrl, '/api/session/login', {
    login: input.login,
    password: input.password,
  });
  let sessionBody = (await response.json()) as {
    accessToken?: unknown;
    accessExpiresAt?: unknown;
    twoFactorRequired?: unknown;
    challengeToken?: unknown;
  };
  if (sessionBody.twoFactorRequired === true && typeof sessionBody.challengeToken === 'string') {
    const code = (await promptLine('authenticator code: ')).trim();
    if (!code) {
      fail('authenticator code must not be empty');
    }
    response = await postSession(input.relayUrl, '/api/session/2fa/verify', {
      challengeToken: sessionBody.challengeToken,
      code,
    });
    sessionBody = (await response.json()) as typeof sessionBody;
  }
  if (
    typeof sessionBody.accessToken !== 'string' ||
    typeof sessionBody.accessExpiresAt !== 'string'
  ) {
    fail('unexpected login response');
  }
  const refreshToken = refreshCookieValue(response);
  if (!refreshToken) {
    fail('relay did not send the refresh cookie');
  }
  return {
    accessToken: sessionBody.accessToken,
    accessExpiresAt: sessionBody.accessExpiresAt,
    refreshToken,
  };
}
