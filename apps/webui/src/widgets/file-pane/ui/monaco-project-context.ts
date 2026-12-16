export interface MonacoProjectContext {
  projectId: string;
  filePath: string;
}

let current: MonacoProjectContext | null = null;

export function setMonacoProjectContext(context: MonacoProjectContext | null): void {
  current = context;
}

export function getMonacoProjectContext(): MonacoProjectContext | null {
  return current;
}
