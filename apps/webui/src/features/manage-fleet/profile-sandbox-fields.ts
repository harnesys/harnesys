import type { SandboxPolicy, UpdateExecutionProfileBody } from '@harnesys/contracts';

export const SANDBOX_PATHS_MAX = 64;
export const SANDBOX_PATH_MAX_LEN = 1024;

export const HOST_PROTECTION_ITEMS = [
  { value: 'off', label: 'Unrestricted' },
  { value: 'os', label: 'OS sandbox' },
] as const;

export const SANDBOX_NETWORK_ITEMS = [
  { value: 'deny', label: 'Blocked' },
  { value: 'allow', label: 'Allowed' },
] as const;

export const SANDBOX_ENV_ITEMS = [
  { value: 'whitelist', label: 'Minimal' },
  { value: 'inherit', label: 'Inherit host environment' },
] as const;

export const SANDBOX_FALLBACK_ITEMS = [
  { value: 'stop', label: 'Stop the run' },
  { value: 'continue', label: 'Continue without sandbox' },
] as const;

export interface HostProtectionFields {
  mode: 'off' | 'os';
  network: 'deny' | 'allow';
  env: 'whitelist' | 'inherit';
  allowFallback: boolean;
  writePathsText: string;
  readPathsText: string;
}

export function hostProtectionFieldsOf(
  policy: SandboxPolicy | null | undefined,
): HostProtectionFields {
  if (policy === undefined || policy === null || policy.mode === 'off') {
    return {
      mode: 'off',
      network: 'deny',
      env: 'whitelist',
      allowFallback: false,
      writePathsText: '',
      readPathsText: '',
    };
  }
  return {
    mode: 'os',
    network: policy.network ?? 'deny',
    env: policy.env ?? 'whitelist',
    allowFallback: policy.allowFallback === true,
    writePathsText: pathListText(policy.writePaths),
    readPathsText: pathListText(policy.readPaths),
  };
}

export function sandboxPolicyOf(fields: HostProtectionFields): SandboxPolicy {
  if (fields.mode === 'off') {
    return { mode: 'off' };
  }
  const writePaths = parsePathList(fields.writePathsText);
  const readPaths = parsePathList(fields.readPathsText);
  return {
    mode: 'os',
    network: fields.network,
    env: fields.env,
    ...(fields.allowFallback ? { allowFallback: true } : {}),
    ...(writePaths.length > 0 ? { writePaths } : {}),
    ...(readPaths.length > 0 ? { readPaths } : {}),
  };
}

export function hostProtectionDirty(
  fields: HostProtectionFields,
  stored: SandboxPolicy | null | undefined,
): boolean {
  return !policiesEqual(sandboxPolicyOf(fields), stored ?? { mode: 'off' });
}

export function hostProtectionInvalid(fields: HostProtectionFields): boolean {
  if (fields.mode !== 'os') {
    return false;
  }
  return (
    pathListError(fields.writePathsText) !== null || pathListError(fields.readPathsText) !== null
  );
}

export function pathListError(text: string): string | null {
  const paths = parsePathList(text);
  if (paths.length > SANDBOX_PATHS_MAX) {
    return `At most ${SANDBOX_PATHS_MAX} paths`;
  }
  if (paths.some((path) => path.length > SANDBOX_PATH_MAX_LEN)) {
    return `Each path must be ${SANDBOX_PATH_MAX_LEN} characters or fewer`;
  }
  return null;
}

export function parsePathList(text: string): string[] {
  const paths: string[] = [];
  for (const line of text.split('\n')) {
    const trimmed = line.trim();
    if (trimmed !== '') {
      paths.push(trimmed);
    }
  }
  return paths;
}

export function profileDetailsPatch(input: {
  name: string;
  isolation: 'host' | 'container';
  dockerImage: string;
  sandboxFields: HostProtectionFields;
}): UpdateExecutionProfileBody {
  return {
    name: input.name.trim(),
    isolation: input.isolation,
    dockerImage: input.isolation === 'container' ? input.dockerImage.trim() || null : null,
    ...(input.isolation === 'host' ? { sandboxPolicy: sandboxPolicyOf(input.sandboxFields) } : {}),
  };
}

function pathListText(paths: string[] | undefined): string {
  return (paths ?? []).join('\n');
}

function policiesEqual(left: SandboxPolicy, right: SandboxPolicy): boolean {
  return JSON.stringify(normalizePolicy(left)) === JSON.stringify(normalizePolicy(right));
}

function normalizePolicy(policy: SandboxPolicy): unknown {
  if (policy.mode === 'off') {
    return { mode: 'off' };
  }
  return {
    mode: 'os',
    network: policy.network ?? 'deny',
    env: policy.env ?? 'whitelist',
    allowFallback: policy.allowFallback === true,
    writePaths: policy.writePaths ?? [],
    readPaths: policy.readPaths ?? [],
  };
}
