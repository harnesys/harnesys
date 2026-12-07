import { BusinessRuleException, ConflictException, EntityNotFoundException } from '@harnesys/brix';
import type { ToolchainLanguage } from '@harnesys/contracts';

export class ToolchainRuntimeNotFoundException extends EntityNotFoundException {
  constructor(runtimeId: string) {
    super(`runtime ${runtimeId} is not installed`, { runtimeId });
  }
}

export class ToolchainRuntimeInUseException extends ConflictException {
  constructor(language: ToolchainLanguage, runtimeId: string) {
    super(`runtime ${runtimeId} is pinned for ${language}; switch to another version first`, {
      language,
      runtimeId,
    });
  }
}

export class ToolchainRuntimeInstallException extends BusinessRuleException {
  constructor(message: string) {
    super(message);
  }
}
