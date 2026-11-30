import { Module } from '@harnesys/brix';
import { CreateHostTerminalUseCase } from './create-host-terminal.use-case.ts';
import { CreateTerminalSessionUseCase } from './create-terminal-session.use-case.ts';
import { DeleteTerminalSessionUseCase } from './delete-terminal-session.use-case.ts';
import { ListTerminalSessionsUseCase } from './list-terminal-sessions.use-case.ts';
import { RenameTerminalSessionUseCase } from './rename-terminal-session.use-case.ts';
import { StopTerminalSessionUseCase } from './stop-terminal-session.use-case.ts';

@Module({
  providers: [
    ListTerminalSessionsUseCase,
    CreateTerminalSessionUseCase,
    CreateHostTerminalUseCase,
    DeleteTerminalSessionUseCase,
    RenameTerminalSessionUseCase,
    StopTerminalSessionUseCase,
  ],
  exports: [
    ListTerminalSessionsUseCase,
    CreateTerminalSessionUseCase,
    CreateHostTerminalUseCase,
    DeleteTerminalSessionUseCase,
    RenameTerminalSessionUseCase,
    StopTerminalSessionUseCase,
  ],
})
export class TerminalUseCaseModule {}
