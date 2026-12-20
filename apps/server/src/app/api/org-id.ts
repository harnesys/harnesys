import { createParamDecorator, ForbiddenException } from '@harnesys/brix';
import { OrgIdRequiredException } from '../domain/fleet/fleet.error.ts';
import {
  ORG_ID_HEADER,
  ORG_SCOPE_MISMATCH_MESSAGE,
  orgScopeFromRequest,
} from './guards/worker-desk-proxy.ts';

interface OrgIdResolutionOptions {
  allowQuery: boolean;
}

export function resolveOrgIdFromRequest(request: Request, options: OrgIdResolutionOptions): string {
  const url = new URL(request.url);
  const scope = orgScopeFromRequest(url, request.headers.get(ORG_ID_HEADER));
  if (scope.mismatch) {
    throw new ForbiddenException(ORG_SCOPE_MISMATCH_MESSAGE);
  }
  if (scope.orgId) {
    return scope.orgId;
  }
  if (options.allowQuery) {
    const query = url.searchParams.get('orgId')?.trim() ?? '';
    if (query) {
      return query;
    }
  }
  throw new OrgIdRequiredException();
}

export const OrgIdHeader = createParamDecorator((_data, context) =>
  resolveOrgIdFromRequest(context.request, { allowQuery: false }),
);

export const OrgIdFromRequest = createParamDecorator((_data, context) =>
  resolveOrgIdFromRequest(context.request, { allowQuery: true }),
);

export const BearerToken = createParamDecorator((_data, context) => {
  const header = context.request.headers.get('Authorization') ?? '';
  if (header.startsWith('Bearer ')) {
    return header.slice('Bearer '.length).trim();
  }
  return '';
});
