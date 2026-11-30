import { Injectable } from '@harnesys/brix';
import {
  type HostExecInput,
  HostExecPort,
  type HostExecResult,
} from '../../../domain/host/host-exec.port.ts';
import { SshMasterPort } from '../../../domain/host/ssh-master.port.ts';
import { runSshProcess } from './ssh-process.ts';

@Injectable()
export class HostExecAdapter extends HostExecPort {
  constructor(private readonly master: SshMasterPort) {
    super();
  }

  async run(orgId: string, connectionId: string, input: HostExecInput): Promise<HostExecResult> {
    const master = await this.master.ensure(orgId, connectionId);
    if (input.argv !== undefined) {
      const result = await runSshProcess([...master.args, ...input.argv], {
        stdin: input.stdin,
        timeoutMs: input.timeoutMs,
      });
      return { code: result.code, stdout: result.stdout, stderr: result.stderr };
    }
    const result = await runSshProcess([...master.args, '/bin/sh', '-s'], {
      stdin: input.script ?? input.stdin ?? '',
      timeoutMs: input.timeoutMs,
    });
    return { code: result.code, stdout: result.stdout, stderr: result.stderr };
  }
}
