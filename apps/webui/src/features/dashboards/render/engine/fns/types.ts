export interface ExprFnContext {
  nowMs: number;
}

export type ExprFn = (args: readonly unknown[], context?: ExprFnContext) => unknown;
