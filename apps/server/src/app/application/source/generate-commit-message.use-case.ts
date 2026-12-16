import { Injectable } from '@harnesys/brix';
import { TextGenerationPort } from '../../domain/model-execution/text.port.ts';
import type { LlmModel, LlmProvider } from '../../domain/provider/llm-provider.port.ts';
import { LlmModelPort, LlmProviderPort } from '../../domain/provider/llm-provider.port.ts';
import { createOrgModelsPort } from '../../domain/provider/org-models.ts';
import { SecretStorePort } from '../../domain/secret/secret-store.port.ts';
import { OrgSettingsPort } from '../../domain/skills/org-settings.port.ts';
import { GitVcsPort } from '../../domain/source/git-vcs.port.ts';
import type { GitFileStatusMap } from '../../domain/source/git-vcs.types.ts';
import {
  GitOperationException,
  SourcePathInvalidException,
} from '../../domain/source/source.error.ts';
import { measuredCall } from '../../domain/usage/measured-call.ts';
import { ModelCallLedgerPort } from '../../domain/usage/model-call-ledger.port.ts';
import {
  buildCommitPrompt,
  COMMIT_MAX_FILES,
  COMMIT_RECENT_MESSAGES,
  type CommitPromptFile,
  cleanCommitMessage,
  isNoisyCommitPath,
} from './commit-message-prompt.ts';
import { GitWorktreeResolver } from './git-worktree-resolver.ts';
import { mapGitVcsError } from './map-git-vcs-error.ts';

export interface GenerateCommitMessageInput {
  orgId: string;
  sourceId: string;
  hostId: string;
  worktreeId: string;
  paths: string[];
}

export interface GenerateCommitMessageResult {
  message: string;
}

const COMMIT_REASONING_EFFORT = 'none';

@Injectable()
export class GenerateCommitMessageUseCase {
  constructor(
    private readonly worktrees: GitWorktreeResolver,
    private readonly git: GitVcsPort,
    private readonly settings: OrgSettingsPort,
    private readonly providers: LlmProviderPort,
    private readonly models: LlmModelPort,
    private readonly secrets: SecretStorePort,
    private readonly text: TextGenerationPort,
    private readonly ledger: ModelCallLedgerPort,
  ) {}

  async execute(
    input: GenerateCommitMessageInput,
    onDelta: (text: string) => void,
  ): Promise<GenerateCommitMessageResult> {
    const paths = [...new Set(input.paths.map((path) => path.trim()).filter(Boolean))];
    if (paths.length === 0) {
      throw new SourcePathInvalidException('select at least one file');
    }
    const { cwd } = await this.worktrees.resolve(input.orgId, input.sourceId, {
      hostId: input.hostId,
      worktreeId: input.worktreeId,
    });
    const statuses = await this.git.getFileStatus(cwd);
    const selected = paths.filter((path) => {
      const status = statuses.map[path];
      return status !== undefined && status !== 'ignored';
    });
    if (selected.length === 0) {
      throw new SourcePathInvalidException('selected files have no changes');
    }
    const files = this.collectFiles(selected.slice(0, COMMIT_MAX_FILES), statuses.map);
    const diffPaths = files.map((file) => file.path).filter((path) => !isNoisyCommitPath(path));
    const [{ vcs }, diff, recent] = await Promise.all([
      this.settings.load(input.orgId),
      this.git.getCommitDiff(cwd, diffPaths),
      this.git.log(cwd, COMMIT_RECENT_MESSAGES),
    ]);
    const binding = await this.resolveBinding(input.orgId, vcs.commitModelId);
    const { system, prompt } = buildCommitPrompt({
      files,
      diff,
      instructions: vcs.commitInstructions,
      recentMessages: recent.map((commit) => commit.subject),
    });
    try {
      const result = await measuredCall(
        (entry) => this.ledger.record(input.orgId, entry),
        {
          kind: 'chat',
          purpose: 'source.commit_message',
          model: binding.model.name,
          modelId: binding.model.id ?? null,
        },
        () =>
          this.text.generateStream(
            binding,
            {
              system,
              prompt,
              effort: COMMIT_REASONING_EFFORT,
              orgId: input.orgId,
            },
            onDelta,
          ),
        (generated) => generated.usage,
      );
      const message = cleanCommitMessage(result.text);
      if (!message) {
        throw new GitOperationException(
          'the model returned no commit message; pick a chat model in VCS settings',
        );
      }
      return { message };
    } catch (err) {
      return mapGitVcsError(err);
    }
  }

  private collectFiles(paths: string[], statusMap: GitFileStatusMap): CommitPromptFile[] {
    const files: CommitPromptFile[] = [];
    for (const path of paths) {
      const status = statusMap[path];
      if (status !== undefined) {
        files.push({ path, status });
      }
    }
    return files;
  }

  private async resolveBinding(orgId: string, commitModelId: string) {
    const ref = await this.resolveModel(orgId, commitModelId);
    const provider = await this.providers.findById(orgId, ref.providerId);
    if (!provider) {
      throw new GitOperationException('commit message model provider not found');
    }
    return createOrgModelsPort(orgId, this.providers, this.models, this.secrets).get(
      provider.name,
      ref.name,
    );
  }

  private async resolveModel(orgId: string, commitModelId: string): Promise<LlmModel> {
    const pinned = commitModelId.trim();
    if (pinned) {
      const model = await this.models.findById(orgId, pinned);
      if (!model) {
        throw new GitOperationException('commit message model not found, pick another in settings');
      }
      return this.assertChatModel(model);
    }
    const fallback = await this.firstChatModel(orgId);
    if (!fallback) {
      throw new GitOperationException('attach a chat model to generate commit messages');
    }
    return fallback;
  }

  private async firstChatModel(orgId: string): Promise<LlmModel | undefined> {
    const providers: LlmProvider[] = (await this.providers.list(orgId)).filter(
      (provider) => provider.enabled,
    );
    for (const provider of providers) {
      const model = (await this.models.listByProvider(orgId, provider.id)).find(
        (entry) => entry.kind === 'chat',
      );
      if (model) {
        return model;
      }
    }
    return undefined;
  }

  private assertChatModel(model: LlmModel): LlmModel {
    if (model.kind !== 'chat') {
      throw new GitOperationException(`model ${model.name} is not a chat model`);
    }
    return model;
  }
}
