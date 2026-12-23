import { Module } from '@harnesys/brix';
import { OrgPromptsPort } from '../../domain/prompts/org-prompts.port.ts';
import { OrgPromptsAdapter } from './org-prompts.adapter.ts';

@Module({
  global: true,
  providers: [{ provide: OrgPromptsPort, useClass: OrgPromptsAdapter }],
  exports: [OrgPromptsPort],
})
export class PromptsModule {}
