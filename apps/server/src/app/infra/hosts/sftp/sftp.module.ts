import { Module } from '@harnesys/brix';
import { SftpPort } from '../../../domain/host/sftp.port.ts';
import { SftpAdapter } from './sftp.adapter.ts';

@Module({
  global: true,
  providers: [{ provide: SftpPort, useClass: SftpAdapter }],
  exports: [SftpPort],
})
export class SftpModule {}
