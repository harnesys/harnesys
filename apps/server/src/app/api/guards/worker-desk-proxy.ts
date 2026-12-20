export const ORG_ID_HEADER = 'X-Org-Id';
export const ORG_SCOPE_MISMATCH_MESSAGE = 'X-Org-Id header does not match organization in path';

export interface OrgRequestScope {
  /** Organization from the `/api/orgs/:orgId/...` path segment, when present. */
  readonly pathOrgId: string | null;
  /** Organization from the `X-Org-Id` header, when non-empty. */
  readonly headerOrgId: string | null;
  /** Safe source of truth: path wins for org-scoped routes, header otherwise. */
  readonly orgId: string | null;
  /** Both path and header carry an org id and they disagree; callers must reject. */
  readonly mismatch: boolean;
}

export function extractBearerToken(authorization: string | null): string | null {
  if (!authorization?.startsWith('Bearer ')) {
    return null;
  }
  const token = authorization.slice('Bearer '.length).trim();
  return token.length > 0 ? token : null;
}

export function orgIdFromPath(url: URL): string | null {
  const match = url.pathname.match(/^\/api\/orgs\/([^/]+)(?:\/|$)/);
  const raw = match?.[1];
  if (raw === undefined) {
    return null;
  }
  let decoded = raw;
  try {
    decoded = decodeURIComponent(raw);
  } catch {
    // Malformed escapes can never match a real org id; keep the raw value so callers
    // still treat the route as path-org-scoped instead of falling back to a header.
    decoded = raw;
  }
  if (!decoded || decoded === 'activate') {
    return null;
  }
  return decoded;
}

function normalizeHeaderOrgId(orgHeader: string | null): string | null {
  const trimmed = orgHeader?.trim() ?? '';
  return trimmed.length > 0 ? trimmed : null;
}

export function orgScopeFromRequest(url: URL, orgHeader: string | null): OrgRequestScope {
  const pathOrgId = orgIdFromPath(url);
  const headerOrgId = normalizeHeaderOrgId(orgHeader);
  const mismatch = pathOrgId !== null && headerOrgId !== null && pathOrgId !== headerOrgId;
  const orgId = pathOrgId ?? headerOrgId;
  return { pathOrgId, headerOrgId, orgId, mismatch };
}

export function orgIdFromRequest(url: URL, orgHeader: string | null): string | null {
  return orgScopeFromRequest(url, orgHeader).orgId;
}
