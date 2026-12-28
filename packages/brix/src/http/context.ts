import { AsyncLocalStorage } from 'node:async_hooks';
import type { Context } from 'hono';

export interface BrixVariables {
  traceId: string;
  [key: string]: unknown;
}

export interface BrixEnv {
  Variables: BrixVariables;
}

export type BrixContext = Context<BrixEnv>;

export interface TraceSource {
  get(key: string): unknown;
  req: { header(name: string): string | undefined };
}

export const TRACE_ID_KEY = 'traceId';
export const USER_ID_KEY = 'userId';
export const ORG_ID_KEY = 'orgId';

export const TRACE_ID_PATTERN = /^[A-Za-z0-9._-]{1,128}$/;

export function isValidTraceId(value: string | undefined): value is string {
  return typeof value === 'string' && TRACE_ID_PATTERN.test(value);
}

export function createTraceId(header: string | undefined): string {
  return isValidTraceId(header) ? header : crypto.randomUUID();
}

export function getTraceId(source: TraceSource): string | undefined {
  const stored = source.get(TRACE_ID_KEY);
  if (typeof stored === 'string') {
    return stored;
  }
  const header = source.req.header('x-request-id');
  return isValidTraceId(header) ? header : undefined;
}

export interface RequestActor {
  userId?: string;
  orgId?: string;
}

export interface RequestLogContext {
  traceId?: string;
  userId?: string;
  orgId?: string;
}

function readNonEmptyString(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

export interface RequestContextStore {
  get(key: string): unknown;
  set(key: string, value: unknown): void;
}

export interface RequestContext {
  request: Request;
  get<T>(key: string): T | undefined;
  set<T>(key: string, value: T): void;
}

const requestContextStorage = new AsyncLocalStorage<RequestContext>();

export function createRequestContext(request: Request, store: RequestContextStore): RequestContext {
  return {
    request,
    get<T>(key: string): T | undefined {
      return store.get(key) as T | undefined;
    },
    set<T>(key: string, value: T): void {
      store.set(key, value);
    },
  };
}

export function runWithRequestContext<T>(ctx: RequestContext, fn: () => T): T {
  return requestContextStorage.run(ctx, fn);
}

export function getRequestContext(): RequestContext | undefined {
  return requestContextStorage.getStore();
}

export function getContextValue<T>(key: string): T | undefined {
  return requestContextStorage.getStore()?.get<T>(key);
}

export function setContextValue<T>(key: string, value: T): void {
  const ctx = requestContextStorage.getStore();
  if (ctx === undefined) {
    throw new Error('setContextValue called outside of a request context');
  }
  ctx.set(key, value);
}

export function setRequestContextActor(actor: RequestActor): void {
  const ctx = requestContextStorage.getStore();
  if (ctx === undefined) {
    return;
  }
  const userId = readNonEmptyString(actor.userId);
  if (userId !== undefined) {
    ctx.set(USER_ID_KEY, userId);
  }
  const orgId = readNonEmptyString(actor.orgId);
  if (orgId !== undefined) {
    ctx.set(ORG_ID_KEY, orgId);
  }
}

export function getRequestLogContext(): RequestLogContext {
  const ctx = requestContextStorage.getStore();
  if (ctx === undefined) {
    return {};
  }
  const result: RequestLogContext = {};
  const traceId = readNonEmptyString(ctx.get<string>(TRACE_ID_KEY));
  if (traceId !== undefined) {
    result.traceId = traceId;
  }
  const userId = readNonEmptyString(ctx.get<string>(USER_ID_KEY));
  if (userId !== undefined) {
    result.userId = userId;
  }
  const orgId = readNonEmptyString(ctx.get<string>(ORG_ID_KEY));
  if (orgId !== undefined) {
    result.orgId = orgId;
  }
  return result;
}
