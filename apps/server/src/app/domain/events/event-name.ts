export const PLATFORM_NAMESPACE = 'platform';

export const EVENT_NAME_PATTERN = /^[a-z][a-z0-9.-]*:[a-z][a-z0-9-]*:[a-z][a-z0-9-]*$/;

const globCache = new Map<string, Bun.Glob>();

export function isValidEventName(name: string): boolean {
  return EVENT_NAME_PATTERN.test(name);
}

export function namespaceOf(name: string): string | null {
  if (!isValidEventName(name)) {
    return null;
  }
  return name.slice(0, name.indexOf(':'));
}

export function addonEventName(addonId: string, domain: string, name: string): string {
  return `${addonId}:${domain}:${name}`;
}

export function matchesEventPattern(pattern: string, name: string): boolean {
  if (!pattern.includes('*')) {
    return pattern === name;
  }
  let glob = globCache.get(pattern);
  if (glob === undefined) {
    glob = new Bun.Glob(pattern);
    globCache.set(pattern, glob);
  }
  return glob.match(name);
}
