import type { ExprSuggestion } from '../model/agent-graph-help';

export interface GraphFieldContext {
  nodes: { id: string; type: string }[];
  suggestions: (nodeType: string | undefined, field: string) => ExprSuggestion[];
}
