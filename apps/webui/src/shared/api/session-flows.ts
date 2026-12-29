import { env } from '@/shared/config/env';
import { installDesktopSessionBridge } from './session-bridge';
import { readSessionJson, SessionFailure, toSessionFailure } from './session-errors';
import { commitAccessGrant } from './session-grant';
import {
  isWebCookieSession,
  nonEmptyString,
  postSessionJson,
  scrubLegacyStoredRefresh,
  storeRefresh,
} from './session-transport';

export interface LoginGrant {
  accessToken: string;
  accessExpiresAt: string | null;
  refreshToken: string | null;
}

export interface AcceptInviteInput {
  code: string;
  login: string;
  password: string;
}

export interface AcceptedInviteSession {
  userId: string;
  orgId: string;
  twoFactorRequired?: true;
  challengeToken?: string;
  challengeExpiresAt?: string | null;
}

export type SessionLoginResult =
  | ({ twoFactorRequired: false } & LoginGrant)
  | {
      twoFactorRequired: true;
      challengeToken: string;
      challengeExpiresAt: string | null;
    };

export interface OwnerInitInput {
  login: string;
  name: string;
  password: string;
}

interface AccessBody {
  accessToken?: unknown;
  accessExpiresAt?: unknown;
  refreshToken?: unknown;
}

function readGrantedAccess(
  response: Response,
  body: AccessBody | null,
  webMode: boolean,
): LoginGrant {
  const nextAccess = nonEmptyString(body?.accessToken);
  if (nextAccess === null) {
    throw new SessionFailure(
      response.status,
      'SESSION_ERROR',
      'Login response has no access token',
    );
  }
  const refreshToken = webMode ? null : nonEmptyString(body?.refreshToken);
  if (!webMode) {
    storeRefresh(refreshToken);
  }
  commitAccessGrant(nextAccess, !webMode);
  return {
    accessToken: nextAccess,
    accessExpiresAt: nonEmptyString(body?.accessExpiresAt),
    refreshToken,
  };
}

export async function sessionLogin(login: string, password: string): Promise<SessionLoginResult> {
  await installDesktopSessionBridge();
  const webMode = isWebCookieSession();
  if (webMode) {
    scrubLegacyStoredRefresh();
  }
  const path = webMode ? '/api/session/web/login' : '/api/session/login';
  const response = await postSessionJson(path, { login, password }, webMode);
  if (!response.ok) {
    throw await toSessionFailure(response);
  }
  const body = (await readSessionJson(response)) as AccessBody & {
    twoFactorRequired?: unknown;
    challengeToken?: unknown;
    challengeExpiresAt?: unknown;
  };
  if (body?.twoFactorRequired === true) {
    const challengeToken = nonEmptyString(body.challengeToken);
    if (challengeToken === null) {
      throw new SessionFailure(response.status, 'SESSION_ERROR', 'Login response has no challenge');
    }
    return {
      twoFactorRequired: true,
      challengeToken,
      challengeExpiresAt: nonEmptyString(body.challengeExpiresAt),
    };
  }
  return { twoFactorRequired: false, ...readGrantedAccess(response, body, webMode) };
}

export async function sessionVerifyTwoFactor(
  challengeToken: string,
  code: string,
): Promise<LoginGrant> {
  const webMode = isWebCookieSession();
  const path = webMode ? '/api/session/web/2fa/verify' : '/api/session/2fa/verify';
  const response = await postSessionJson(path, { challengeToken, code }, webMode);
  if (!response.ok) {
    throw await toSessionFailure(response);
  }
  const body = (await readSessionJson(response)) as AccessBody;
  return readGrantedAccess(response, body, webMode);
}

export async function sessionOwnerStatus(): Promise<boolean> {
  try {
    const response = await fetch(`${env.localHostOrigin}/api/session/owner/status`);
    if (!response.ok) {
      return true;
    }
    const body = (await readSessionJson(response)) as { initialized?: unknown };
    return body?.initialized !== false;
  } catch {
    return true;
  }
}

export async function sessionOwnerInit(input: OwnerInitInput): Promise<void> {
  const webMode = isWebCookieSession();
  if (webMode) {
    scrubLegacyStoredRefresh();
  }
  const path = webMode ? '/api/session/web/owner/init' : '/api/session/owner/init';
  const response = await postSessionJson(path, input, webMode);
  if (!response.ok) {
    throw await toSessionFailure(response);
  }
  if (webMode) {
    const body = (await readSessionJson(response)) as { accessToken?: unknown } | null;
    if (typeof body?.accessToken === 'string' && body.accessToken !== '') {
      commitAccessGrant(body.accessToken, false);
    }
  }
}

export async function sessionAcceptInvite(
  input: AcceptInviteInput,
): Promise<AcceptedInviteSession> {
  const webMode = isWebCookieSession();
  if (webMode) {
    scrubLegacyStoredRefresh();
  }
  const path = webMode ? '/api/invites/web/accept' : '/api/invites/accept';
  const response = await postSessionJson(path, input, webMode);
  if (!response.ok) {
    throw await toSessionFailure(response);
  }
  const body = (await readSessionJson(response)) as {
    userId?: unknown;
    orgId?: unknown;
    accessToken?: unknown;
    twoFactorRequired?: unknown;
    challengeToken?: unknown;
    challengeExpiresAt?: unknown;
  };
  const userId = nonEmptyString(body?.userId);
  const orgId = nonEmptyString(body?.orgId);
  if (userId === null || orgId === null) {
    throw new SessionFailure(response.status, 'SESSION_ERROR', 'Invite accept response is invalid');
  }
  const challengeToken = nonEmptyString(body?.challengeToken);
  if (body?.twoFactorRequired === true && challengeToken !== null) {
    return {
      userId,
      orgId,
      twoFactorRequired: true,
      challengeToken,
      challengeExpiresAt: nonEmptyString(body.challengeExpiresAt),
    };
  }
  if (webMode) {
    const nextAccess = nonEmptyString(body.accessToken);
    if (nextAccess === null) {
      throw new SessionFailure(
        response.status,
        'SESSION_ERROR',
        'Invite accept response has no session grant',
      );
    }
    commitAccessGrant(nextAccess, false);
    return { userId, orgId };
  }
  const signedIn = await sessionLogin(input.login, input.password);
  if (signedIn.twoFactorRequired) {
    return {
      userId,
      orgId,
      twoFactorRequired: true,
      challengeToken: signedIn.challengeToken,
      challengeExpiresAt: signedIn.challengeExpiresAt,
    };
  }
  return { userId, orgId };
}
