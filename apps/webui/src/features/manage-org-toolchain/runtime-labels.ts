import type { ToolchainInstaller, ToolchainLanguage } from '@harnesys/contracts';

export interface RuntimeLanguageCopy {
  title: string;
  description: string;
  installPlaceholder: string;
  installHelp: string;
  emptyTitle: string;
  emptyDescription: string;
  installerMissing?: {
    title: string;
    help: string;
  };
}

export const RUNTIME_LANGUAGE_COPY: Record<ToolchainLanguage, RuntimeLanguageCopy> = {
  node: {
    title: 'Node.js',
    description: 'JavaScript runtime used by terminals, language servers, and package tooling.',
    installPlaceholder: '24 or 24.11.0',
    installHelp:
      'Downloads a standalone build into the nvm layout (~/.nvm/versions/node). A major version installs the newest release in that line. The nvm command itself is not required.',
    emptyTitle: 'No Node versions discovered',
    emptyDescription: 'Install a version below, or install one with nvm/fnm and refresh.',
  },
  python: {
    title: 'Python',
    description: 'Python interpreter used by scripts, language servers, and project tooling.',
    installPlaceholder: '3.12 or 3.12.8',
    installHelp:
      'Installs with uv when available, otherwise pyenv. uv-managed interpreters land in ~/.local/share/uv/python.',
    emptyTitle: 'No Python versions discovered',
    emptyDescription:
      'Install a version below with uv or pyenv, then it appears here. Until then the login shell resolves system python.',
    installerMissing: {
      title: 'Python installs need uv or pyenv',
      help: 'Install uv (https://docs.astral.sh/uv) or pyenv, then press Refresh. Existing uv, pyenv, mise, and asdf interpreters are already detected.',
    },
  },
  rust: {
    title: 'Rust',
    description: 'Rust toolchains managed by rustup; Auto follows the rustup default toolchain.',
    installPlaceholder: 'stable or 1.93.0',
    installHelp:
      'Installs with rustup. A channel (stable, beta, nightly) or a version (1.93) is accepted. Toolchains land in ~/.rustup/toolchains.',
    emptyTitle: 'No Rust toolchains discovered',
    emptyDescription:
      'Install rustup first, then install a toolchain below. Existing toolchains are detected automatically.',
    installerMissing: {
      title: 'Rust installs need rustup',
      help: 'Install rustup (https://rustup.rs), then press Refresh. Existing rustup toolchains are already detected.',
    },
  },
  go: {
    title: 'Go',
    description: 'Official Go toolchains from go.dev, installed under ~/.sdk.',
    installPlaceholder: '1.27 or 1.27.4',
    installHelp:
      'Downloads an official Go toolchain into ~/.sdk. A minor version installs the newest patch in that line.',
    emptyTitle: 'No Go toolchains discovered',
    emptyDescription:
      'Install a version below, or install one with mise/asdf and refresh. System Go stays on PATH until a version is pinned.',
  },
};

export const INSTALLER_LABEL: Record<ToolchainInstaller, string> = {
  bundled: 'bundled download',
  uv: 'uv',
  pyenv: 'pyenv',
  rustup: 'rustup',
};
