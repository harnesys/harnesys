import { toolPermissionKey } from 'harnesys';

export interface PermissionInterruptView {
  toolName?: string;
  operation?: string;
  path?: string;
  fileAction?: string;
  label: string;
}

export interface PermissionInterruptLike {
  reason?: string;
  tool?: {
    name?: string;
    operation?: string;
    subject?: unknown;
  };
}

function fileSubjectOf(subject: unknown): { path?: string; action?: string } | undefined {
  if (typeof subject !== 'object' || subject === null || !('file' in subject)) {
    return undefined;
  }
  const file = (subject as { file?: unknown }).file;
  if (typeof file !== 'object' || file === null) {
    return undefined;
  }
  const record = file as { path?: unknown; action?: unknown };
  return {
    ...(typeof record.path === 'string' ? { path: record.path } : {}),
    ...(typeof record.action === 'string' ? { action: record.action } : {}),
  };
}

function toolLabelOf(toolName: string, operation: string | undefined): string {
  return operation === undefined ? toolName : `${toolName} (${operation})`;
}

function operationForFileAction(action: string | undefined): string | undefined {
  if (action === 'read') {
    return toolPermissionKey('read_file');
  }
  if (action === 'edit') {
    return toolPermissionKey('write_file');
  }
  return undefined;
}

function fileLabelOf(path: string, action: string | undefined): string {
  return action === undefined ? path : `${path} (${action})`;
}

function fileView(input: {
  toolName?: string;
  operation?: string;
  path: string;
  action?: string;
  toolPart?: string;
}): PermissionInterruptView {
  const filePart = fileLabelOf(input.path, input.action);
  return {
    ...(input.toolName === undefined ? {} : { toolName: input.toolName }),
    ...(input.operation === undefined ? {} : { operation: input.operation }),
    path: input.path,
    ...(input.action === undefined ? {} : { fileAction: input.action }),
    label: input.toolPart === undefined ? filePart : `${input.toolPart} on ${filePart}`,
  };
}

function filePermissionView(input: {
  toolName?: string;
  operation?: string;
  toolPart?: string;
  path: string;
  action?: string;
}): PermissionInterruptView {
  return fileView({
    ...(input.toolName === undefined ? {} : { toolName: input.toolName }),
    ...(input.operation === undefined ? {} : { operation: input.operation }),
    ...(input.toolPart === undefined ? {} : { toolPart: input.toolPart }),
    path: input.path,
    ...(input.action === undefined ? {} : { action: input.action }),
  });
}

function toolPermissionView(
  toolName: string,
  operation: string | undefined,
  toolPart: string | undefined,
): PermissionInterruptView {
  return {
    toolName,
    ...(operation === undefined ? {} : { operation }),
    label: toolPart ?? toolName,
  };
}

export function permissionInterruptView(
  interrupt: PermissionInterruptLike,
): PermissionInterruptView {
  const toolName = interrupt.tool?.name;
  const file = fileSubjectOf(interrupt.tool?.subject);
  const operation =
    interrupt.tool?.operation ??
    (toolName !== undefined && file?.action !== undefined
      ? toolPermissionKey(toolName)
      : operationForFileAction(file?.action));
  const toolPart = toolName === undefined ? undefined : toolLabelOf(toolName, operation);
  if (file?.path !== undefined) {
    return filePermissionView({
      ...(toolName === undefined ? {} : { toolName }),
      ...(operation === undefined ? {} : { operation }),
      ...(toolPart === undefined ? {} : { toolPart }),
      path: file.path,
      ...(file.action === undefined ? {} : { action: file.action }),
    });
  }
  if (toolName !== undefined) {
    return toolPermissionView(toolName, operation, toolPart);
  }
  return { label: interrupt.reason?.trim() || 'permission ask' };
}

export function permissionGuidance(view: PermissionInterruptView): string {
  if (view.path !== undefined) {
    return 'File access outside the node workspace cannot be granted by node.permissions.allow; point node.workspace at a directory containing that path or add file access for the agent, or handle the error on an error edge, then retry.';
  }
  if (view.operation !== undefined) {
    return `Grant it upfront with node.permissions.allow: ["${view.operation}"] (deny policies cannot be overridden), or handle the error on an error edge, then retry.`;
  }
  return 'Grant the permission upfront in the workflow/node capabilities, handle the error on an error edge, or avoid that tool, then retry.';
}
