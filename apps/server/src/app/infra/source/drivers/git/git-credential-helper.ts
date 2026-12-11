import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { GitOperationException } from '../../../../domain/source/source.error.ts';
import { runGit } from './git-run.ts';

export function credentialHelperScript(credentialUrl: string): string {
  return (
    `!f() { t=$(curl -sf '${credentialUrl}') || exit 0; ` +
    `printf 'username=x-access-token\\npassword=%s\\n' "$t"; }; f`
  );
}

export async function applyCredentialHelper(
  repoPath: string,
  remoteUrl: string,
  credentialUrl: string,
): Promise<void> {
  const repo = resolve(repoPath);
  if (!existsSync(repo)) {
    throw new GitOperationException(`clone root missing: ${repo}`);
  }
  const parsed = new URL(remoteUrl);
  if (parsed.protocol !== 'https:') {
    return;
  }
  parsed.username = '';
  parsed.password = '';
  const configKey = `credential.${parsed.protocol}//${parsed.host}.helper`;
  await runGit(['remote', 'set-url', 'origin', parsed.toString()], repo);
  await runGit(['config', '--replace-all', configKey, credentialHelperScript(credentialUrl)], repo);
}
