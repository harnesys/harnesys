import {
  getContextValue,
  getRequestContext,
  mapToErrorResponse,
  TRACE_ID_KEY,
} from '@harnesys/brix';
import { AppsException } from '../../domain/apps/errors.ts';

function errorResponse(error: AppsException): Response {
  const requestContext = getRequestContext();
  const path = requestContext ? new URL(requestContext.request.url).pathname : '';
  const storedTraceId = getContextValue<string>(TRACE_ID_KEY);
  const traceId = storedTraceId ?? requestContext?.request.headers.get('x-request-id') ?? undefined;
  const body = mapToErrorResponse(error, { path, ...(traceId ? { traceId } : {}) });
  return Response.json(body, {
    status: error.status,
    headers: { 'Cache-Control': 'no-store' },
  });
}

export async function appsResponse<T>(run: () => T | Promise<T>): Promise<T | Response> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof AppsException) {
      return errorResponse(error);
    }
    throw error;
  }
}
