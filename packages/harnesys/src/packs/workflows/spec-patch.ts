export type JsonPatchOperation =
  | { op: 'add'; path: string; value: unknown }
  | { op: 'replace'; path: string; value: unknown }
  | { op: 'remove'; path: string }
  | { op: 'test'; path: string; value: unknown };

export class SpecPatchError extends Error {
  readonly index: number;
  readonly path: string;

  constructor(index: number, path: string, message: string) {
    super(`specPatch[${index}] (${path || '/'}): ${message}`);
    this.name = 'SpecPatchError';
    this.index = index;
    this.path = path;
  }
}

type Container = Record<string, unknown> | unknown[];

function parsePointer(path: string, index: number): string[] {
  if (path === '') {
    return [];
  }
  if (!path.startsWith('/')) {
    throw new SpecPatchError(index, path, 'JSON Pointer path must start with "/"');
  }
  return path
    .slice(1)
    .split('/')
    .map((segment) => segment.replace(/~1/g, '/').replace(/~0/g, '~'));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function cloneValue<T>(value: T): T {
  if (value === undefined) {
    return value;
  }
  return JSON.parse(JSON.stringify(value)) as T;
}

function arrayIndex(
  token: string,
  length: number,
  index: number,
  path: string,
  allowEnd: boolean,
): number {
  if (token === '-') {
    if (!allowEnd) {
      throw new SpecPatchError(index, path, '"-" is only valid as the final add token');
    }
    return length;
  }
  if (!/^(0|[1-9]\d*)$/.test(token)) {
    throw new SpecPatchError(index, path, `invalid array index "${token}"`);
  }
  const parsed = Number(token);
  if (parsed > length || (!allowEnd && parsed === length)) {
    throw new SpecPatchError(index, path, `array index ${token} is out of bounds`);
  }
  return parsed;
}

function readAt(doc: unknown, tokens: readonly string[], index: number, path: string): unknown {
  let current: unknown = doc;
  for (const token of tokens) {
    if (Array.isArray(current)) {
      const position = arrayIndex(token, current.length, index, path, false);
      current = current[position];
      continue;
    }
    if (!isRecord(current)) {
      throw new SpecPatchError(
        index,
        path,
        `cannot traverse token "${token}" through a non-container`,
      );
    }
    if (!Object.hasOwn(current, token)) {
      throw new SpecPatchError(index, path, `path does not exist at token "${token}"`);
    }
    current = current[token];
  }
  return current;
}

function parentAt(
  doc: unknown,
  tokens: readonly string[],
  index: number,
  path: string,
): { parent: Container; key: string } {
  if (tokens.length === 0) {
    throw new SpecPatchError(index, path, 'the root document has no parent');
  }
  const parentTokens = tokens.slice(0, -1);
  const key = tokens[tokens.length - 1] ?? '';
  let current: unknown = doc;
  for (const token of parentTokens) {
    if (Array.isArray(current)) {
      const position = arrayIndex(token, current.length, index, path, false);
      current = current[position];
      continue;
    }
    if (!isRecord(current)) {
      throw new SpecPatchError(
        index,
        path,
        `cannot traverse token "${token}" through a non-container`,
      );
    }
    if (!Object.hasOwn(current, token)) {
      throw new SpecPatchError(index, path, `path does not exist at token "${token}"`);
    }
    current = current[token];
  }
  if (!Array.isArray(current) && !isRecord(current)) {
    throw new SpecPatchError(index, path, 'parent path is not an object or array');
  }
  return { parent: current, key };
}

function stableStringify(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map((entry) => stableStringify(entry)).join(',')}]`;
  }
  if (isRecord(value)) {
    const entries = Object.keys(value)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${stableStringify(value[key])}`);
    return `{${entries.join(',')}}`;
  }
  return JSON.stringify(value) ?? 'undefined';
}

function deepEqual(left: unknown, right: unknown): boolean {
  return stableStringify(left) === stableStringify(right);
}

function testAt(
  doc: unknown,
  tokens: readonly string[],
  index: number,
  operation: Extract<JsonPatchOperation, { op: 'test' }>,
): void {
  const actual = readAt(doc, tokens, index, operation.path);
  if (!deepEqual(actual, operation.value)) {
    throw new SpecPatchError(index, operation.path, 'test operation value does not match');
  }
}

function addAt(
  doc: unknown,
  tokens: readonly string[],
  index: number,
  operation: Extract<JsonPatchOperation, { op: 'add' }>,
): unknown {
  if (tokens.length === 0) {
    return cloneValue(operation.value);
  }
  const { parent, key } = parentAt(doc, tokens, index, operation.path);
  if (Array.isArray(parent)) {
    const position = arrayIndex(key, parent.length, index, operation.path, true);
    parent.splice(position, 0, cloneValue(operation.value));
  } else {
    parent[key] = cloneValue(operation.value);
  }
  return doc;
}

function replaceAt(
  doc: unknown,
  tokens: readonly string[],
  index: number,
  operation: Extract<JsonPatchOperation, { op: 'replace' }>,
): unknown {
  if (tokens.length === 0) {
    return cloneValue(operation.value);
  }
  const { parent, key } = parentAt(doc, tokens, index, operation.path);
  if (Array.isArray(parent)) {
    const position = arrayIndex(key, parent.length, index, operation.path, false);
    parent[position] = cloneValue(operation.value);
    return doc;
  }
  // Object fields are upserted by replace: workflow specs omit optional keys
  // (e.g. meta.description), and agents routinely edit them via replace.
  parent[key] = cloneValue(operation.value);
  return doc;
}

function removeAt(
  doc: unknown,
  tokens: readonly string[],
  index: number,
  operation: Extract<JsonPatchOperation, { op: 'remove' }>,
): unknown {
  if (tokens.length === 0) {
    throw new SpecPatchError(index, operation.path, 'cannot remove the root document');
  }
  const { parent, key } = parentAt(doc, tokens, index, operation.path);
  if (Array.isArray(parent)) {
    const position = arrayIndex(key, parent.length, index, operation.path, false);
    parent.splice(position, 1);
    return doc;
  }
  if (!Object.hasOwn(parent, key)) {
    throw new SpecPatchError(index, operation.path, 'remove target does not exist');
  }
  delete parent[key];
  return doc;
}

function applyOperation(doc: unknown, operation: JsonPatchOperation, index: number): unknown {
  const tokens = parsePointer(operation.path, index);
  switch (operation.op) {
    case 'test':
      testAt(doc, tokens, index, operation);
      return doc;
    case 'add':
      return addAt(doc, tokens, index, operation);
    case 'replace':
      return replaceAt(doc, tokens, index, operation);
    case 'remove':
      return removeAt(doc, tokens, index, operation);
  }
}

export function applyJsonPatch(
  document: unknown,
  operations: readonly JsonPatchOperation[],
): unknown {
  let doc = cloneValue(document);
  for (const [index, operation] of operations.entries()) {
    doc = applyOperation(doc, operation, index);
  }
  return doc;
}
