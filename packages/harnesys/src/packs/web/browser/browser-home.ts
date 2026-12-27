import { homedir } from 'node:os';
import { join, resolve } from 'node:path';

/** Data home shared with the host: `HARNESYS_HOME`, else `~/.harnesys`. */
export function browserHome(env: NodeJS.ProcessEnv = process.env): string {
  const fromEnv = env.HARNESYS_HOME?.trim();
  if (fromEnv) {
    return resolve(fromEnv);
  }
  return join(homedir(), '.harnesys');
}
