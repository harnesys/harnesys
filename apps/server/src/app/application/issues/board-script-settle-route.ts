export type BoardScriptSettleRoute =
  | { kind: 'matched'; matchedRuleIds: string[] }
  | { kind: 'none' }
  | { kind: 'stale' };
