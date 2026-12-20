import { fileURLToPath } from 'node:url';
import { startIsolatedStack, stopIsolatedStack, writeState } from './stack.ts';

export default async function globalSetup(): Promise<void> {
  const e2eDir = fileURLToPath(new URL('..', import.meta.url));
  await stopIsolatedStack();
  const state = await startIsolatedStack(e2eDir);
  writeState(state);
}
