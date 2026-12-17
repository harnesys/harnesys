import { Inject, Injectable, Logger } from '@harnesys/brix';
import { EVAL_PANE_MAX_AGE_MS } from '../../domain/eval/eval-policy.ts';
import { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import { reapEvalSandboxDirs } from './eval-sandbox-roots.ts';
import { reapEvalPanes, sanitizeCliErrorText } from './isolated-cli-home.ts';

@Injectable()
export class EvalTempDirReaper {
  private readonly logger: Logger;

  constructor(
    private readonly layout: HostFsLayoutPort,
    @Inject(Logger) logger: Logger,
  ) {
    this.logger = logger.child('eval-temp-dir-reaper');
  }

  async onModuleInit(): Promise<void> {
    const home = this.layout.home();
    await this.reap('eval pane reap failed', () => reapEvalPanes(home, EVAL_PANE_MAX_AGE_MS));
    await this.reap('eval workspace reap failed', () =>
      reapEvalSandboxDirs(home, 'workspaces', EVAL_PANE_MAX_AGE_MS),
    );
    await this.reap('eval check reap failed', () =>
      reapEvalSandboxDirs(home, 'checks', EVAL_PANE_MAX_AGE_MS),
    );
  }

  private async reap(label: string, work: () => Promise<void>): Promise<void> {
    try {
      await work();
    } catch (error) {
      this.logger.warn(
        { error: sanitizeCliErrorText(error instanceof Error ? error.message : String(error)) },
        label,
      );
    }
  }
}
