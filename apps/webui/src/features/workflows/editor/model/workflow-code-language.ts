export function monacoLanguageForShell(shell: string): string {
  if (shell === 'powershell') {
    return 'powershell';
  }
  return 'shell';
}
