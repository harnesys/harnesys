import { SandboxError } from './errors.ts';

export const SANDBOX_MAX_CONTEXT_DEPTH = 64;

export function utf8ByteLength(text: string): number {
  let bytes = 0;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (code < 0x80) {
      bytes += 1;
    } else if (code < 0x800) {
      bytes += 2;
    } else if (code >= 0xd800 && code <= 0xdbff) {
      const next = text.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        bytes += 4;
        i += 1;
      } else {
        bytes += 3;
      }
    } else {
      bytes += 3;
    }
  }
  return bytes;
}

function invalidInput(message: string, path: string): SandboxError {
  return new SandboxError('invalid_input', 'input', message, { path });
}

function childPath(path: string, key: string): string {
  if (/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(key)) {
    return `${path}.${key}`;
  }
  return `${path}[${JSON.stringify(key)}]`;
}

function isPlainObject(value: object): boolean {
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

class ContextSerializer {
  private readonly chunks: string[] = [];
  private readonly seen = new Set<object>();
  private bytes = 0;
  private readonly maxBytes: number;

  constructor(maxBytes: number) {
    this.maxBytes = maxBytes;
  }

  serialize(context: unknown): string {
    if (context === null || typeof context !== 'object' || Array.isArray(context)) {
      throw invalidInput('Sandbox context must be a plain JSON object', '$');
    }
    if (!isPlainObject(context)) {
      throw invalidInput('Sandbox context must be a plain JSON object', '$');
    }
    this.writeValue(context, '$', 0);
    return this.chunks.join('');
  }

  private push(text: string, path: string): void {
    const bytes = utf8ByteLength(text);
    if (bytes > 0 && this.bytes + bytes > this.maxBytes) {
      throw new SandboxError(
        'input_too_large',
        'input',
        `Sandbox context exceeds maxInputBytes (${this.maxBytes} bytes)`,
        { path, details: { limitBytes: this.maxBytes } },
      );
    }
    this.bytes += bytes;
    this.chunks.push(text);
  }

  private writeValue(value: unknown, path: string, depth: number): void {
    if (value === null) {
      this.push('null', path);
      return;
    }
    if (typeof value === 'boolean') {
      this.push(value ? 'true' : 'false', path);
      return;
    }
    if (typeof value === 'string') {
      this.push(JSON.stringify(value), path);
      return;
    }
    if (typeof value === 'number') {
      if (!Number.isFinite(value)) {
        throw invalidInput(`Non-finite number is not valid JSON context at ${path}`, path);
      }
      this.push(JSON.stringify(value), path);
      return;
    }
    if (typeof value !== 'object') {
      throw invalidInput(
        `Unsupported context value type "${typeof value}" at ${path}; context must be JSON data`,
        path,
      );
    }
    if (depth > SANDBOX_MAX_CONTEXT_DEPTH) {
      throw invalidInput(
        `Context exceeds maximum nesting depth (${SANDBOX_MAX_CONTEXT_DEPTH}) at ${path}`,
        path,
      );
    }
    if (this.seen.has(value)) {
      throw invalidInput(`Circular reference in context at ${path}`, path);
    }
    if (Array.isArray(value)) {
      this.writeArray(value, path, depth);
      return;
    }
    if (!isPlainObject(value)) {
      throw invalidInput(`Non-plain object is not valid JSON context at ${path}`, path);
    }
    this.writeObject(value, path, depth);
  }

  private writeArray(value: unknown[], path: string, depth: number): void {
    this.seen.add(value);
    this.push('[', path);
    for (let i = 0; i < value.length; i += 1) {
      if (i > 0) {
        this.push(',', path);
      }
      const item = value[i];
      if (item === undefined) {
        this.push('null', `${path}[${i}]`);
      } else {
        this.writeValue(item, `${path}[${i}]`, depth + 1);
      }
    }
    this.push(']', path);
    this.seen.delete(value);
  }

  private readProperty(value: Record<string, unknown>, key: string, path: string): unknown {
    try {
      return value[key];
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw invalidInput(`Cannot read context property at ${path}: ${message}`, path);
    }
  }

  private writeObject(value: object, path: string, depth: number): void {
    const record = value as Record<string, unknown>;
    const keys = Object.keys(record);
    this.seen.add(value);
    this.push('{', path);
    let emitted = 0;
    for (const key of keys) {
      const propPath = childPath(path, key);
      const propValue = this.readProperty(record, key, propPath);
      if (propValue === undefined) {
        continue;
      }
      if (emitted > 0) {
        this.push(',', path);
      }
      this.push(JSON.stringify(key), path);
      this.push(':', path);
      this.writeValue(propValue, propPath, depth + 1);
      emitted += 1;
    }
    this.push('}', path);
    this.seen.delete(value);
  }
}

export function serializeContext(context: unknown, maxBytes: number): string {
  return new ContextSerializer(maxBytes).serialize(context);
}
