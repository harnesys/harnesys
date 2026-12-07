import type { ToolchainLanguage } from '@harnesys/contracts';
import { goRuntimeProvider } from './go-runtimes.ts';
import { nodeRuntimeProvider } from './node-runtimes.ts';
import { pythonRuntimeProvider } from './python-runtimes.ts';
import type { ToolchainRuntimeProvider } from './runtime-types.ts';
import { rustRuntimeProvider } from './rust-runtimes.ts';

const PROVIDERS: Record<ToolchainLanguage, ToolchainRuntimeProvider> = {
  node: nodeRuntimeProvider,
  python: pythonRuntimeProvider,
  rust: rustRuntimeProvider,
  go: goRuntimeProvider,
};

export function runtimeProviderFor(language: ToolchainLanguage): ToolchainRuntimeProvider {
  return PROVIDERS[language];
}

export const RUNTIME_PROVIDERS: readonly ToolchainRuntimeProvider[] = Object.values(PROVIDERS);
