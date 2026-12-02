const SECRET_ENV_KEYS: ReadonlySet<string> = new Set([
  'DATABASE_URL',
  'NPM_TOKEN',
  'OWNER_PASSWORD',
  'POSTGRES_PASSWORD',
  'TAURI_SIGNING_PRIVATE_KEY',
  'TAURI_SIGNING_PRIVATE_KEY_PASSWORD',
  'TELEGRAM_API_HASH',
]);

const SECRET_ENV_PATTERN = /^HARNESYS_[A-Z0-9_]*(?:_KEY|_SECRET|_TOKEN|_PASSWORD)$/;

export function isSecretEnvKey(key: string): boolean {
  return SECRET_ENV_KEYS.has(key) || SECRET_ENV_PATTERN.test(key);
}

export function scrubSecretEnv(env: NodeJS.ProcessEnv = process.env): string[] {
  const removed: string[] = [];
  for (const key of Object.keys(env)) {
    if (!isSecretEnvKey(key)) {
      continue;
    }
    delete env[key];
    removed.push(key);
  }
  return removed;
}
