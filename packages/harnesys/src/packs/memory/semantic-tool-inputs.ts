import type { SemanticScope } from '../../ports/memory.ts';

export interface MemoryWriteEntry {
  scope: SemanticScope;
  text: string;
  key?: string;
  supersedes?: string[];
  importance?: number;
}

export interface MemoryWriteInput {
  scope?: SemanticScope;
  text?: string;
  key?: string;
  supersedes?: string[];
  importance?: number;
  facts?: MemoryWriteEntry[];
}

export interface MemoryWriteFailure {
  index: number;
  key?: string;
  error: string;
}

export interface MemoryListInput {
  scope?: SemanticScope;
  limit?: number;
  compact?: boolean;
  includeArchived?: boolean;
}

export interface MemorySearchInput {
  query?: string;
  k?: number;
  minScore?: number;
  scope?: SemanticScope;
}

export interface MemoryGetInput {
  id?: string;
  key?: string;
  scope?: SemanticScope;
}

export interface MemoryUpdateEntry {
  id?: string;
  key?: string;
  scope?: SemanticScope;
  text: string;
  importance?: number;
}

export interface MemoryUpdateInput {
  id?: string;
  key?: string;
  scope?: SemanticScope;
  text?: string;
  importance?: number;
  updates?: MemoryUpdateEntry[];
}

export interface MemoryUpdateFailure {
  ref: string;
  error: string;
}

export interface MemoryDeleteInput {
  id?: string;
  ids?: string[];
  key?: string;
  keys?: string[];
  scope?: SemanticScope;
  purge?: boolean;
}

export interface MemoryDeleteFailure {
  ref: string;
  error: string;
}

export interface MemoryDeleteResult {
  mode: 'archive' | 'purge';
  deleted: string[];
  not_found: string[];
  failed: MemoryDeleteFailure[];
}

export interface MemoryMergeInput {
  ids?: string[];
  key?: string;
  text?: string;
}

export interface MemoryDeleteTarget {
  ref: string;
  target: { id?: string; key?: string; scope?: SemanticScope };
}
