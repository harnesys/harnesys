import { Module } from '@harnesys/brix';
import { ContentTreeCache } from './content-tree-cache.ts';
import { CopyPathsUseCase } from './copy-paths.use-case.ts';
import { DownloadPathUseCase } from './download-path.use-case.ts';
import { DuplicatePathUseCase } from './duplicate-path.use-case.ts';
import { ImportPathsUseCase } from './import-paths.use-case.ts';
import { ListTreeUseCase } from './list-tree.use-case.ts';
import { MkdirUseCase } from './mkdir.use-case.ts';
import { MovePathsUseCase } from './move-paths.use-case.ts';
import { ReadFileUseCase } from './read-file.use-case.ts';
import { RemovePathUseCase } from './remove-path.use-case.ts';
import { ReplaceContentUseCase } from './replace-content.use-case.ts';
import { RevealPathUseCase } from './reveal-path.use-case.ts';
import { SearchContentUseCase } from './search-content.use-case.ts';
import { StatPathUseCase } from './stat-path.use-case.ts';
import { WriteFileUseCase } from './write-file.use-case.ts';

@Module({
  providers: [
    ContentTreeCache,
    ListTreeUseCase,
    ReadFileUseCase,
    WriteFileUseCase,
    MkdirUseCase,
    MovePathsUseCase,
    CopyPathsUseCase,
    ImportPathsUseCase,
    RemovePathUseCase,
    StatPathUseCase,
    DuplicatePathUseCase,
    RevealPathUseCase,
    DownloadPathUseCase,
    SearchContentUseCase,
    ReplaceContentUseCase,
  ],
  exports: [
    ListTreeUseCase,
    ReadFileUseCase,
    WriteFileUseCase,
    MkdirUseCase,
    MovePathsUseCase,
    CopyPathsUseCase,
    ImportPathsUseCase,
    RemovePathUseCase,
    StatPathUseCase,
    DuplicatePathUseCase,
    RevealPathUseCase,
    DownloadPathUseCase,
    SearchContentUseCase,
    ReplaceContentUseCase,
  ],
})
export class ContentUseCaseModule {}
