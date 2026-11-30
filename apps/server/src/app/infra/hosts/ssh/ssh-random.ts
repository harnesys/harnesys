import { randomBytes } from 'node:crypto';

export function safeRandomName(): string {
  return randomBytes(8).toString('hex');
}
