export interface HookTemplate {
  name: string;
  label: string;
  description: string;
  content: string;
}

export const HOOK_TEMPLATES: HookTemplate[] = [
  {
    name: 'pre-commit',
    label: 'pre-commit',
    description: 'Runs before a commit is created. Exit non-zero to block the commit.',
    content:
      '#!/bin/sh\nset -e\n\n# Add checks here (lint, tests). Exit non-zero to block the commit.\n',
  },
  {
    name: 'commit-msg',
    label: 'commit-msg',
    description: 'Validates or edits the commit message before committing.',
    content: '#!/bin/sh\nset -e\n\n# $1 is the path to the commit message file.\n',
  },
  {
    name: 'prepare-commit-msg',
    label: 'prepare-commit-msg',
    description: 'Runs before the commit message editor opens.',
    content: '#!/bin/sh\nset -e\n\n# $1 is the commit message file, $2 the message source.\n',
  },
  {
    name: 'pre-push',
    label: 'pre-push',
    description: 'Runs before objects are pushed to a remote.',
    content: '#!/bin/sh\nset -e\n\n# $1 is the remote name, $2 the remote URL.\n',
  },
  {
    name: 'pre-rebase',
    label: 'pre-rebase',
    description: 'Runs before a rebase starts.',
    content: '#!/bin/sh\nset -e\n\n# Exit non-zero to block the rebase.\n',
  },
  {
    name: 'post-checkout',
    label: 'post-checkout',
    description: 'Runs after a checkout or worktree switch.',
    content: '#!/bin/sh\nset -e\n\n# Runs after the working tree is updated.\n',
  },
  {
    name: 'post-merge',
    label: 'post-merge',
    description: 'Runs after a successful merge or pull.',
    content: '#!/bin/sh\nset -e\n\n# Runs after a merge or pull updates the working tree.\n',
  },
];

export function hookTemplate(name: string): HookTemplate | undefined {
  return HOOK_TEMPLATES.find((template) => template.name === name);
}
