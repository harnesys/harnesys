import { ZodError } from 'zod';
import { Inject } from '../di/inject';
import { Injectable } from '../di/injectable';
import { getRequestContext, getRequestLogContext } from '../http/context';
import { Logger } from '../logging/logger';
import { CLIENT_ABORTED_STATUS, isClientAbortError } from './client-abort';
import { DomainException } from './domain-exception';
import { HttpException } from './http-exception';

export const APP_FILTER = 'APP_FILTER';

export interface ErrorResponse {
  statusCode: number;
  errorCode: string;
  message: string;
  path: string;
  timestamp: string;
  traceId?: string;
  details?: unknown;
}

export interface ErrorMappingArgs {
  path: string;
  traceId?: string;
  method?: string;
  userId?: string;
  orgId?: string;
}

export type ErrorMapper = (err: unknown, args: ErrorMappingArgs) => ErrorResponse;

export abstract class ErrorFilter {
  abstract map(err: unknown, args: ErrorMappingArgs): ErrorResponse;
}

const domainStatusByCode: Record<string, number> = {
  ENTITY_NOT_FOUND: 404,
  CONFLICT: 409,
  FORBIDDEN: 403,
  UNAUTHORIZED: 401,
  VALIDATION_ERROR: 400,
  UNSUPPORTED_CAPABILITY: 400,
  VOICE_CATALOG_UNSUPPORTED: 404,
  MODEL_PROVIDER_ERROR: 502,
  BUSINESS_RULE_VIOLATION: 422,
  BOARD_VALIDATION: 400,
  UNKNOWN_BOARD_STATUS: 400,
  RULE_VALIDATION: 400,
  STATUS_NOT_EMPTY: 409,
  SOURCE_HOST_MISMATCH: 422,
  SOURCE_MATERIALIZATION_ABSENT: 404,
  SOURCE_MATERIALIZATION_FAILED: 500,
  PRESET_NOT_FOUND: 404,
  PRESET_VALIDATION: 400,
  PRESET_CONFLICT: 409,
  PRESET_IMMUTABLE: 403,
  INTEGRATION_NOT_FOUND: 404,
  INTEGRATION_NOT_CONNECTED: 409,
  INTEGRATION_SCOPE_MISSING: 409,
  INTEGRATION_NOT_CONFIGURED: 500,
  INTEGRATION_GITHUB_APP_NOT_CONFIGURED: 500,
  INTEGRATION_WEBHOOK_SIGNATURE_INVALID: 401,
  INTEGRATION_TOKEN_REFRESH_FAILED: 502,
  INTEGRATION_PROVIDER_ERROR: 502,
  APP_NOT_FOUND: 404,
  APP_KIND_UNKNOWN: 400,
  APP_FIELDS_INVALID: 400,
  ACCOUNT_NOT_FOUND: 404,
};

interface ErrorBodyInput {
  statusCode: number;
  errorCode: string;
  message: string;
  details?: unknown;
}

function toResponse(
  input: ErrorBodyInput,
  args: { path: string; traceId?: string },
): ErrorResponse {
  const body: ErrorResponse = {
    statusCode: input.statusCode,
    errorCode: input.errorCode,
    message: input.message,
    path: args.path,
    timestamp: new Date().toISOString(),
  };
  if (args.traceId !== undefined) {
    body.traceId = args.traceId;
  }
  if (input.details !== undefined) {
    body.details = input.details;
  }
  return body;
}

function isMappedError(err: unknown): boolean {
  return (
    err instanceof HttpException ||
    err instanceof DomainException ||
    err instanceof ZodError ||
    isClientAbortError(err)
  );
}

export function mapToErrorResponse(
  err: unknown,
  args: { path: string; traceId?: string },
): ErrorResponse {
  if (err instanceof HttpException) {
    return toResponse(
      {
        statusCode: err.status,
        errorCode: err.errorCode,
        message: err.message,
        details: err.details,
      },
      args,
    );
  }
  if (err instanceof DomainException) {
    return toResponse(
      {
        statusCode: err.status ?? domainStatusByCode[err.errorCode] ?? 500,
        errorCode: err.errorCode,
        message: err.message,
        details: err.details,
      },
      args,
    );
  }
  if (err instanceof ZodError) {
    return toResponse(
      {
        statusCode: 400,
        errorCode: 'VALIDATION_ERROR',
        message: 'Validation failed',
        details: { issues: err.issues },
      },
      args,
    );
  }
  if (isClientAbortError(err)) {
    return toResponse(
      {
        statusCode: CLIENT_ABORTED_STATUS,
        errorCode: 'CLIENT_ABORTED',
        message: 'Client closed the connection',
      },
      args,
    );
  }
  return toResponse(
    { statusCode: 500, errorCode: 'INTERNAL_ERROR', message: 'Internal Server Error' },
    args,
  );
}

@Injectable()
export class DefaultErrorFilter extends ErrorFilter {
  constructor(@Inject(Logger) private readonly logger: Logger) {
    super();
  }

  map(err: unknown, args: ErrorMappingArgs): ErrorResponse {
    const response = mapToErrorResponse(err, args);
    if (response.statusCode >= 500) {
      const reqCtx = getRequestContext();
      const logCtx = getRequestLogContext();
      const method = args.method ?? reqCtx?.request.method;
      const traceId = args.traceId ?? logCtx.traceId;
      const userId = args.userId ?? logCtx.userId;
      const orgId = args.orgId ?? logCtx.orgId;
      const fields: Record<string, unknown> = {
        err,
        path: args.path,
        statusCode: response.statusCode,
        errorCode: response.errorCode,
      };
      if (method !== undefined) {
        fields.method = method;
      }
      if (traceId !== undefined) {
        fields.traceId = traceId;
      }
      if (userId !== undefined) {
        fields.userId = userId;
      }
      if (orgId !== undefined) {
        fields.orgId = orgId;
      }
      const message = isMappedError(err) ? 'Server error' : 'Unhandled error';
      this.logger.error(fields, message);
    }
    return response;
  }
}
