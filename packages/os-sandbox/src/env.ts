const WHITELISTED_HOST_KEYS: readonly string[] = ['PATH', 'TZ', 'LANG', 'LC_ALL', 'HOME'];

export function pickWhitelistedEnv(
  source: NodeJS.ProcessEnv = process.env,
): Record<string, string> {
  const env: Record<string, string> = {};
  for (const key of WHITELISTED_HOST_KEYS) {
    const value = source[key];
    if (value !== undefined && value.length > 0) {
      env[key] = value;
    }
  }
  return env;
}

export function resolveSpawnEnv(input: {
  mode: 'whitelist' | 'inherit';
  overlay: Record<string, string>;
  host?: NodeJS.ProcessEnv;
}): Record<string, string> {
  const host = input.host ?? process.env;
  if (input.mode === 'inherit') {
    const env: Record<string, string> = {};
    for (const [key, value] of Object.entries(host)) {
      if (value !== undefined) {
        env[key] = value;
      }
    }
    return { ...env, ...input.overlay };
  }
  return { ...pickWhitelistedEnv(host), ...input.overlay };
}
