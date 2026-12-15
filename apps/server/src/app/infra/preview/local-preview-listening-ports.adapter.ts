import { Configuration, Injectable } from '@harnesys/brix';
import type { PreviewListeningPort } from '@harnesys/contracts';
import type { AppConfig } from '../../../config.schema.ts';
import { PreviewListeningPortsPort } from '../../domain/preview/preview-listening-ports.port.ts';
import { listDarwinListeningPorts } from './preview-listening-ports.darwin.ts';
import { listLinuxListeningPorts } from './preview-listening-ports.linux.ts';
import { listWindowsListeningPorts } from './preview-listening-ports.windows.ts';

@Injectable()
export class LocalPreviewListeningPortsAdapter extends PreviewListeningPortsPort {
  constructor(@Configuration() private readonly appConfig: AppConfig) {
    super();
  }

  async list(): Promise<PreviewListeningPort[]> {
    try {
      const rootPid = process.pid;
      const excludedPort = this.appConfig.server.port;
      if (process.platform === 'linux') {
        return await listLinuxListeningPorts(rootPid, excludedPort);
      }
      if (process.platform === 'darwin') {
        return await listDarwinListeningPorts(rootPid, excludedPort);
      }
      if (process.platform === 'win32') {
        return await listWindowsListeningPorts(rootPid, excludedPort);
      }
      return [];
    } catch {
      return [];
    }
  }
}
