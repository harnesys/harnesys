import { Logger } from '@harnesys/brix';

class SilentLogger extends Logger {
  child(): Logger {
    return new SilentLogger();
  }

  info(): void {}

  debug(): void {}

  warn(): void {}

  error(): void {}
}

export function silentLogger(): Logger {
  return new SilentLogger();
}
