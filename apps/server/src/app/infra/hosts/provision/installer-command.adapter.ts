import { Injectable } from '@harnesys/brix';
import {
  HostProvisionInstallerPort,
  type InstallerCommand,
  type InstallerCommandInput,
} from '../../../application/hosts/host-job-runner.ts';
import { INSTALLER_SCRIPT } from './installer-text.ts';

@Injectable()
export class InstallerCommandAdapter extends HostProvisionInstallerPort {
  installer(input: InstallerCommandInput): InstallerCommand {
    const prologue = Object.entries(input.env)
      .map(([key, value]) => `export ${key}=${shellQuote(value)}`)
      .join('\n');
    return {
      argv: ['/bin/sh', '-s', ...input.flags],
      stdin: `${prologue}\n${INSTALLER_SCRIPT}`,
    };
  }
}

function shellQuote(value: string): string {
  return `'${value.replaceAll("'", "'\\''")}'`;
}
