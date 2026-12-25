import { DEFAULT_MEMORY_POLICY } from '@harnesys/contracts';
import {
  MEMORY_EMBEDDINGS_HINT,
  PolicyNumber,
  PolicySection,
  type PolicySectionProps,
  policyBool,
  policyNumber,
  SwitchRow,
} from './memory-policy-sections';

export function MemoryReadingSection({ policy, patch, disabled }: PolicySectionProps) {
  return (
    <PolicySection title="Reading" hint={disabled ? MEMORY_EMBEDDINGS_HINT : undefined}>
      <SwitchRow
        id="agent-memory-read"
        label="Project memory into window"
        description="Inject relevant memories into the context window before each run."
        checked={policyBool(policy, 'read', true)}
        disabled={disabled}
        onCheckedChange={(next) => patch({ read: next })}
      />
      <div className="grid grid-cols-2 gap-2">
        <PolicyNumber
          id="agent-memory-project-limit"
          name="projectLimit"
          label="Project limit"
          description="Max memories projected per run. Default 20."
          value={policyNumber(policy, 'projectLimit')}
          fallback={DEFAULT_MEMORY_POLICY.projectLimit}
          disabled={disabled}
          onCommit={(next) => patch({ projectLimit: next ?? undefined })}
        />
        <PolicyNumber
          id="agent-memory-project-budget"
          name="projectBudgetTokens"
          label="Project budget (tokens)"
          description="Token budget for projected memories. Default 800."
          value={policyNumber(policy, 'projectBudgetTokens')}
          fallback={DEFAULT_MEMORY_POLICY.projectBudgetTokens}
          disabled={disabled}
          onCommit={(next) => patch({ projectBudgetTokens: next ?? undefined })}
        />
        <PolicyNumber
          id="agent-memory-pin-budget"
          name="pinBudgetTokens"
          label="Pin budget (tokens)"
          description="Token budget reserved for pins. Default 1500."
          value={policyNumber(policy, 'pinBudgetTokens')}
          fallback={DEFAULT_MEMORY_POLICY.pinBudgetTokens}
          disabled={disabled}
          onCommit={(next) => patch({ pinBudgetTokens: next ?? undefined })}
        />
        <PolicyNumber
          id="agent-memory-fact-clip"
          name="factClipChars"
          label="Fact clip (chars)"
          description="Clip length for fact text in the window. Default 200."
          value={policyNumber(policy, 'factClipChars')}
          fallback={DEFAULT_MEMORY_POLICY.factClipChars}
          disabled={disabled}
          onCommit={(next) => patch({ factClipChars: next ?? undefined })}
        />
        <PolicyNumber
          id="agent-memory-project-min-score"
          name="projectMinScore"
          label="Project min score"
          description="Minimum cosine similarity for projected memories. 0 disables the threshold."
          value={policyNumber(policy, 'projectMinScore')}
          fallback={DEFAULT_MEMORY_POLICY.projectMinScore}
          step={0.05}
          disabled={disabled}
          onCommit={(next) => patch({ projectMinScore: next ?? undefined })}
        />
        <PolicyNumber
          id="agent-memory-project-top-ratio"
          name="projectTopRatio"
          label="Project top ratio"
          description="Keep projected memories within this ratio of the best match. 0 disables it."
          value={policyNumber(policy, 'projectTopRatio')}
          fallback={DEFAULT_MEMORY_POLICY.projectTopRatio}
          step={0.05}
          disabled={disabled}
          onCommit={(next) => patch({ projectTopRatio: next ?? undefined })}
        />
      </div>
      <SwitchRow
        id="agent-memory-project-backfill-hot"
        label="Backfill without embeddings"
        description="Fill leftover projection slots with facts that have no vector yet."
        checked={policyBool(policy, 'projectBackfillHot', DEFAULT_MEMORY_POLICY.projectBackfillHot)}
        disabled={disabled}
        onCheckedChange={(next) => patch({ projectBackfillHot: next })}
      />
      <SwitchRow
        id="agent-memory-project-per-message"
        label="Reproject every message"
        description="Recompute projected memories for each user message instead of once per run."
        checked={policyBool(policy, 'projectPerMessage', DEFAULT_MEMORY_POLICY.projectPerMessage)}
        disabled={disabled}
        onCheckedChange={(next) => patch({ projectPerMessage: next })}
      />
      <SwitchRow
        id="agent-memory-touch-on-project"
        label="Count projected memories as accessed"
        description="Increment access count when a memory is shown in the context window."
        checked={policyBool(
          policy,
          'accessTouchOnProject',
          DEFAULT_MEMORY_POLICY.accessTouchOnProject,
        )}
        disabled={disabled}
        onCheckedChange={(next) => patch({ accessTouchOnProject: next })}
      />
    </PolicySection>
  );
}

export function MemoryRelevanceSection({ policy, patch, disabled }: PolicySectionProps) {
  return (
    <PolicySection title="Relevance" hint={disabled ? MEMORY_EMBEDDINGS_HINT : undefined}>
      <div className="grid grid-cols-2 gap-2">
        <PolicyNumber
          id="agent-memory-relevance-top-k"
          name="relevanceTopK"
          label="Top K"
          description="Max memories fetched per query. Default 8."
          value={policyNumber(policy, 'relevanceTopK')}
          fallback={DEFAULT_MEMORY_POLICY.relevanceTopK}
          disabled={disabled}
          onCommit={(next) => patch({ relevanceTopK: next ?? undefined })}
        />
        <PolicyNumber
          id="agent-memory-relevance-min-chars"
          name="relevanceMinChars"
          label="Min query chars"
          description="Min query length to trigger retrieval. Default 24."
          value={policyNumber(policy, 'relevanceMinChars')}
          fallback={DEFAULT_MEMORY_POLICY.relevanceMinChars}
          disabled={disabled}
          onCommit={(next) => patch({ relevanceMinChars: next ?? undefined })}
        />
        <PolicyNumber
          id="agent-memory-search-min-score"
          name="searchMinScore"
          label="Search min score"
          description="Minimum cosine similarity for memory_read action 'search'. 0 disables the threshold."
          value={policyNumber(policy, 'searchMinScore')}
          fallback={DEFAULT_MEMORY_POLICY.searchMinScore}
          step={0.05}
          disabled={disabled}
          onCommit={(next) => patch({ searchMinScore: next ?? undefined })}
        />
        <PolicyNumber
          id="agent-memory-search-top-ratio"
          name="searchTopRatio"
          label="Search top ratio"
          description="Keep search hits within this ratio of the best match. 0 disables it."
          value={policyNumber(policy, 'searchTopRatio')}
          fallback={DEFAULT_MEMORY_POLICY.searchTopRatio}
          step={0.05}
          disabled={disabled}
          onCommit={(next) => patch({ searchTopRatio: next ?? undefined })}
        />
        <PolicyNumber
          id="agent-memory-search-default-k"
          name="searchDefaultK"
          label="Search default K"
          description="Max results for memory_read action 'search' when k is omitted. Default 10."
          value={policyNumber(policy, 'searchDefaultK')}
          fallback={DEFAULT_MEMORY_POLICY.searchDefaultK}
          disabled={disabled}
          onCommit={(next) => patch({ searchDefaultK: next ?? undefined })}
        />
        <PolicyNumber
          id="agent-memory-search-lexical-weight"
          name="searchLexicalWeight"
          label="Search lexical weight"
          description="Weight of lexical match in memory_read action 'search' ranking. Default 1.5."
          value={policyNumber(policy, 'searchLexicalWeight')}
          fallback={DEFAULT_MEMORY_POLICY.searchLexicalWeight}
          step={0.05}
          disabled={disabled}
          onCommit={(next) => patch({ searchLexicalWeight: next ?? undefined })}
        />
        <PolicyNumber
          id="agent-memory-search-relevance-weight"
          name="searchRelevanceWeight"
          label="Search relevance weight"
          description="Weight of importance, age and access in memory_read action 'search' ranking. Default 0.01."
          value={policyNumber(policy, 'searchRelevanceWeight')}
          fallback={DEFAULT_MEMORY_POLICY.searchRelevanceWeight}
          step={0.005}
          disabled={disabled}
          onCommit={(next) => patch({ searchRelevanceWeight: next ?? undefined })}
        />
      </div>
      <SwitchRow
        id="agent-memory-search-empty-hint"
        label="Empty search hint"
        description="Add a short hint when memory_read action 'search' finds nothing."
        checked={policyBool(policy, 'searchEmptyHint', DEFAULT_MEMORY_POLICY.searchEmptyHint)}
        disabled={disabled}
        onCheckedChange={(next) => patch({ searchEmptyHint: next })}
      />
      <SwitchRow
        id="agent-memory-touch-on-search"
        label="Count search hits as accessed"
        description="Increment access count for memories returned by memory_read action 'search'."
        checked={policyBool(
          policy,
          'accessTouchOnSearch',
          DEFAULT_MEMORY_POLICY.accessTouchOnSearch,
        )}
        disabled={disabled}
        onCheckedChange={(next) => patch({ accessTouchOnSearch: next })}
      />
      <SwitchRow
        id="agent-memory-touch-on-get"
        label="Count reads as accessed"
        description="Increment access count when memory_read action 'get' reads a fact."
        checked={policyBool(policy, 'accessTouchOnGet', DEFAULT_MEMORY_POLICY.accessTouchOnGet)}
        disabled={disabled}
        onCheckedChange={(next) => patch({ accessTouchOnGet: next })}
      />
    </PolicySection>
  );
}
