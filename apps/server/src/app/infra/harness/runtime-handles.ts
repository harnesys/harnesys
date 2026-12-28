import type { HarnessRunHandle } from 'harnesys';

export function failedHarnessHandle(code: string, message: string): HarnessRunHandle {
  return {
    events: (async function* () {
      yield { type: 'run.failed', code, message };
    })(),
    cancel: async () => undefined,
  };
}
