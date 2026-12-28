import 'reflect-metadata';
import type { UnknownClass } from '../di/injectable';
import { controllerPrefixKey } from './controller';
import type { ParamDef } from './params';
import { paramsKey } from './params';

export interface RouteDef {
  method: string;
  path: string;
  handlerName: string;
  params: ParamDef[];
  httpCode?: number;
  bodyLimitBytes?: number;
}

interface StoredRoute {
  method: string;
  path: string;
}

const routeKey = 'http:route';
const httpCodeKey = 'http:http-code';
const bodyLimitKey = 'http:body-limit';

function createRouteDecorator(method: string, path?: string): MethodDecorator {
  return (target, propertyKey) => {
    Reflect.defineMetadata(
      routeKey,
      { method, path: path ?? '' } satisfies StoredRoute,
      target,
      propertyKey,
    );
  };
}

export function Get(path?: string): MethodDecorator {
  return createRouteDecorator('GET', path);
}

export function Post(path?: string): MethodDecorator {
  return createRouteDecorator('POST', path);
}

export function Patch(path?: string): MethodDecorator {
  return createRouteDecorator('PATCH', path);
}

export function Delete(path?: string): MethodDecorator {
  return createRouteDecorator('DELETE', path);
}

export function Put(path?: string): MethodDecorator {
  return createRouteDecorator('PUT', path);
}

export function HttpCode(code: number): MethodDecorator {
  return (target, propertyKey) => {
    Reflect.defineMetadata(httpCodeKey, code, target, propertyKey);
  };
}

export function BodyLimit(maxBytes: number): ClassDecorator & MethodDecorator {
  if (!Number.isInteger(maxBytes) || maxBytes <= 0) {
    throw new RangeError(`BodyLimit must be a positive integer, got ${maxBytes}`);
  }
  return (target: object, propertyKey?: string | symbol): void => {
    if (propertyKey === undefined) {
      Reflect.defineMetadata(bodyLimitKey, maxBytes, target);
    } else {
      Reflect.defineMetadata(bodyLimitKey, maxBytes, target, propertyKey);
    }
  };
}

export function joinPaths(...parts: Array<string | undefined>): string {
  const segments: string[] = [];
  for (const part of parts) {
    if (part === undefined || part === '') {
      continue;
    }
    for (const segment of part.split('/')) {
      if (segment !== '') {
        segments.push(segment);
      }
    }
  }
  return `/${segments.join('/')}`;
}

function collectMethodNames(prototype: object): string[] {
  const names: string[] = [];
  let current: object | null = prototype;
  while (current !== null && current !== Object.prototype) {
    for (const name of Object.getOwnPropertyNames(current)) {
      if (name !== 'constructor' && !names.includes(name)) {
        names.push(name);
      }
    }
    current = Object.getPrototypeOf(current) as object | null;
  }
  return names;
}

function byIndex(left: ParamDef, right: ParamDef): number {
  return left.index - right.index;
}

export function getRouteTable(controller: UnknownClass): RouteDef[] {
  const prefix = Reflect.getMetadata(controllerPrefixKey, controller) as string | undefined;
  const classBodyLimit = Reflect.getMetadata(bodyLimitKey, controller) as number | undefined;
  const prototype = controller.prototype as object;
  const table: RouteDef[] = [];
  for (const name of collectMethodNames(prototype)) {
    const route = Reflect.getMetadata(routeKey, prototype, name) as StoredRoute | undefined;
    if (route === undefined) {
      continue;
    }
    const params = Reflect.getMetadata(paramsKey, prototype, name) as ParamDef[] | undefined;
    const httpCode = Reflect.getMetadata(httpCodeKey, prototype, name) as number | undefined;
    const methodBodyLimit = Reflect.getMetadata(bodyLimitKey, prototype, name) as
      | number
      | undefined;
    const bodyLimitBytes = methodBodyLimit ?? classBodyLimit;
    const def: RouteDef = {
      method: route.method,
      path: joinPaths(prefix, route.path),
      handlerName: name,
      params: [...(params ?? [])].sort(byIndex),
    };
    if (httpCode !== undefined) {
      def.httpCode = httpCode;
    }
    if (bodyLimitBytes !== undefined) {
      def.bodyLimitBytes = bodyLimitBytes;
    }
    table.push(def);
  }
  return table;
}

function segmentRank(segment: string): 0 | 1 | 2 {
  if (segment.startsWith(':')) {
    return 1;
  }
  if (segment.startsWith('*')) {
    return 2;
  }
  return 0;
}

/**
 * Orders routes so static segments win over params at the first differing
 * segment (`orgs/:orgId/addons/events` must shadow `orgs/:orgId/addons/:id`).
 * Ties keep declaration order (stable sort).
 */
export function compareRouteSpecificity(left: string, right: string): number {
  const leftSegments = left.split('/').filter(Boolean);
  const rightSegments = right.split('/').filter(Boolean);
  const length = Math.min(leftSegments.length, rightSegments.length);
  for (let index = 0; index < length; index += 1) {
    const leftRank = segmentRank(leftSegments[index] as string);
    const rightRank = segmentRank(rightSegments[index] as string);
    if (leftRank !== rightRank) {
      return leftRank - rightRank;
    }
  }
  return 0;
}

export function canonicalRoutePath(path: string): string {
  const normalized = joinPaths(path);
  return normalized
    .split('/')
    .map((segment) => {
      if (!segment.startsWith(':')) {
        return segment;
      }
      const brace = segment.indexOf('{');
      return brace >= 0 ? `:${segment.slice(brace)}` : ':';
    })
    .join('/');
}

export class DuplicateRouteException extends Error {
  constructor(
    readonly method: string,
    readonly path: string,
    readonly firstHandler: string,
    readonly secondHandler: string,
  ) {
    super(
      `Duplicate route registration: ${method} ${path} (${firstHandler} conflicts with ${secondHandler})`,
    );
    this.name = 'DuplicateRouteException';
  }
}

export function assertUniqueRoutes(
  entries: ReadonlyArray<{ controller: UnknownClass; route: RouteDef }>,
): void {
  const seen = new Map<string, string>();
  for (const entry of entries) {
    const method = entry.route.method.toUpperCase();
    const path = joinPaths(entry.route.path);
    const key = `${method} ${canonicalRoutePath(path)}`;
    const handler = `${entry.controller.name}.${entry.route.handlerName}`;
    const existing = seen.get(key);
    if (existing !== undefined) {
      throw new DuplicateRouteException(method, path, existing, handler);
    }
    seen.set(key, handler);
  }
}
