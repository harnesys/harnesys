import { Module } from '@harnesys/brix';
import { AgentUseCaseModule } from '../../application/agents/agent.use-case.module.ts';
import { ThreadUseCaseModule } from '../../application/threads/thread.use-case.module.ts';
import { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import { MachineHomeModule } from '../machine-home/machine-home.module.ts';
import { A2A_BACKEND, type A2ABackend, A2AExecutor, A2AUseCaseBackend } from './executor.ts';
import { A2AWebhookSender } from './push-notifier.ts';
import { A2ATaskStore } from './task-store.ts';
import { A2ATokenStore } from './token-store.ts';
import { A2ATokenVerifier } from './token-verifier.ts';

@Module({
  imports: [MachineHomeModule, ThreadUseCaseModule, AgentUseCaseModule],
  providers: [
    {
      provide: A2ATaskStore,
      useFactory: (layout: HostFsLayoutPort) => new A2ATaskStore(layout),
      inject: [HostFsLayoutPort],
    },
    A2ATokenStore,
    A2ATokenVerifier,
    {
      provide: A2AWebhookSender,
      useFactory: () => new A2AWebhookSender(),
    },
    A2AUseCaseBackend,
    {
      provide: A2A_BACKEND,
      useFactory: (backend: A2AUseCaseBackend) => backend,
      inject: [A2AUseCaseBackend],
    },
    {
      provide: A2AExecutor,
      useFactory: (backend: A2ABackend, tasks: A2ATaskStore, push: A2AWebhookSender) =>
        new A2AExecutor(backend, tasks, push),
      inject: [A2A_BACKEND, A2ATaskStore, A2AWebhookSender],
    },
  ],
  exports: [A2ATokenStore, A2ATokenVerifier, A2AExecutor, A2ATaskStore],
})
export class A2AInfraModule {}
