interface PendingFileEntry {
  file: File;
  editableText: boolean;
}

const pendingFiles = new Map<string, PendingFileEntry>();

export function putPendingFile(
  token: string,
  file: File,
  options?: { editableText?: boolean },
): void {
  pendingFiles.set(token, { file, editableText: Boolean(options?.editableText) });
}

export function getPendingFile(token: string): File | undefined {
  return pendingFiles.get(token)?.file;
}

export function isPendingFileEditableText(token: string): boolean {
  return Boolean(pendingFiles.get(token)?.editableText);
}

export function updatePendingFileText(token: string, text: string): File | undefined {
  const entry = pendingFiles.get(token);
  if (!entry) {
    return undefined;
  }
  const next = new File([text], entry.file.name, {
    type: entry.file.type,
    lastModified: entry.file.lastModified,
  });
  entry.file = next;
  return next;
}

export function prunePendingFiles(keep: readonly string[]): void {
  const kept = new Set(keep);
  for (const token of pendingFiles.keys()) {
    if (!kept.has(token)) {
      pendingFiles.delete(token);
    }
  }
}
