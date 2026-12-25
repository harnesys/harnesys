import type { PermissionMap } from './ports/permissions.ts';
import type { RunLifecycleStatus } from './ports/run-lifecycle-store.ts';
export const PROJECT_META_DIR = '.harnesys';
export const DEFAULT_MAX_READ_CHARS = 64000;
export const DEFAULT_SHELL_TIMEOUT_MS = 120000;
export const MAX_SHELL_TIMEOUT_MS = 600000;
export const DEFAULT_LIST_DIR_LIMIT = 500;
export const DEFAULT_GREP_MAX_RESULTS = 100;
export const DEFAULT_GREP_MAX_CHARS = 30000;
export const DEFAULT_GREP_TIMEOUT_MS = 30000;
export const MAX_GREP_LINE_CHARS = 2000;
export const BINARY_PROBE_BYTES = 8192;
export const DEFAULT_READ_LIMIT = 2000;
export const MAX_READ_LINES = 2000;
export const MAX_READ_LINE_CHARS = 2000;
export const DEFAULT_HTTP_TIMEOUT_MS = 30000;
export const MAX_HTTP_TIMEOUT_MS = 600000;
export const SENSITIVE_ENV_PATH_PATTERNS = ['.env', '**/.env*'];
export const SENSITIVE_SECRET_PATH_PATTERNS = [
  '**/.ssh/**',
  '**/.gnupg/**',
  '**/.aws/**',
  '**/id_rsa',
  '**/id_ed25519',
  '**/*.pem',
  '**/*.p12',
  '**/*.pfx',
  '.npmrc',
  '.netrc',
  '.git-credentials',
  '**/.kube/config',
  '**/.docker/config.json',
];
export const SENSITIVE_PATH_PATTERNS = [
  ...SENSITIVE_ENV_PATH_PATTERNS,
  ...SENSITIVE_SECRET_PATH_PATTERNS,
];
export const HARD_PATH_BLOCKLIST = [
  '.git',
  '.harnesys-mirror',
  '.svn',
  '.hg',
  'node_modules',
  'dist',
];
export const DEFAULT_PATH_BLOCKLIST = [...SENSITIVE_PATH_PATTERNS, ...HARD_PATH_BLOCKLIST];
export const DEFAULT_TOOL_OUTPUT_MAX_CHARS = 30000;
export const DEFAULT_TOOL_OUTPUT_HEAD_CHARS = 8000;
export const DEFAULT_TOOL_OUTPUT_TAIL_CHARS = 8000;
export const DEFAULT_JOURNAL_BATCH = 16;
export const JOURNAL_BATCH = DEFAULT_JOURNAL_BATCH;
export const DEFAULT_LIVE_FLUSH_MS = 100;
export const MIN_LIVE_FLUSH_MS = 50;
export const MAX_LIVE_FLUSH_MS = 2000;
export const IDLE_BACKSTOP_MS = 5000;
export const DEFAULT_LIST_LIMIT = 50;

export const DEFAULT_STALE_RUN_GRACE_MS = 60_000;
export const DEFAULT_LEASE_TTL_MS = 15000;
export const DEFAULT_LEASE_RENEW_MS = 5000;
export const DEFAULT_CLAIMER_SWEEP_MS = 5000;
export const DEFAULT_CLAIMABLE_LIMIT = 10;
export const MAX_ENTRIES = 40;
export const MAX_CHARS = 4000;
export const MAX_BATCH = 16;
export const MAX_SKILL_FILES = 200;
export const MIN_PREFIX_LEN = 8;
export const STREAM_CHUNK_SIZE = 6;
export const LOAD_TOOLS_NAME = 'load_tools';
export const DEFAULT_PIN_MAX_ITEMS = 32;
export const DEFAULT_KNOWLEDGE_TOP_K = 5;
export const DEFAULT_SEMANTIC_AUTO_PROJECT_SESSION = false;
export const DEFAULT_SEMANTIC_AUTO_PROJECT_LONG = true;
export const MEMORY_EXTRACTION_RUBRIC = `Extract only durable facts from the conversation. Apply all filters to each candidate: skip it unless you can answer yes to all:
- Will this still be true in a month?
- Will it be useful in another conversation or thread?
- Is it impossible to retrieve in one step from a tool, a file, the corpus, or the conversation history? (if yes it is retrievable in one step, do not save it)
- Is it more than a one-off detail of the current run (temporary ids, counters, statuses, "checked this time")? (if no, do not save it)
- Is it a fact rather than a rule or instruction? (rules and standing directives belong in pins, not facts)
- Is it absent from memory? Check existing facts with memory_read action "search" before adding; a duplicate should be an UPDATE or SUPERSEDE, never an ADD.
Forbidden content (never extract): task state and statuses, results of a specific run, enumerations of ids or artifacts, references to current files, secrets/tokens/passwords, document contents (the corpus covers them), general world knowledge, complaints, bug reports, QA findings, descriptions of defects or of what was broken, outdated claims about how tools or features behave.
Form: one fact per record; each text is a self-contained statement that needs no thread context; key is a short stable slug from the agent's own domain (for example <topic>-<detail>); if the fact is about the same topic as an existing fact, use memory_write action "update" with the existing key, and create a new key only for a new topic. Tool metadata (author, displayName, ids, tool ids) is not a fact.
Importance scale (0-10): 8-10 = stable rule, preference, or convention that influences decisions; 5-7 = useful fact with a medium lifetime; 1-4 = contextual detail.
If in doubt, do not extract. Respond strictly as JSON: {"facts":[{"text":"...","scope":"session|long","key":"...","importance":5,"confidence":0.0}]} where confidence is optional 0..1. If nothing qualifies, respond {"facts":[]}.`;
export const MEMORY_RECONCILE_RUBRIC = `Reconcile candidate facts against existing facts. For each candidate decide one action:
- ADD: the candidate is new information that passes every filter (still true in a month, useful in another thread, not retrievable in one step, not a one-off run detail, not a rule or instruction, not already in memory).
- UPDATE: the candidate refines an existing fact; provide "existingId" (the id of that fact), the merged text, importance and optional confidence 0..1. Merge by keeping every still-accurate concrete detail of the existing fact (names, numbers, ids, dates, statuses) and adding the new details; never shorten, generalize, or rephrase it into a broader statement.
- NOOP: the candidate adds nothing, is transient, is a rule that belongs in pins, or is already covered.
- SUPERSEDE: the candidate replaces an existing fact; provide "existingId" (the id of that fact), the new text, importance and optional confidence 0..1. Keep every still-accurate concrete detail of the existing fact unless the candidate explicitly contradicts it; never shorten, generalize, or rephrase it into a broader statement. Old facts are never deleted, they are superseded.
- Existing facts are listed with their "id". UPDATE and SUPERSEDE decisions without a valid "existingId" are ignored.
- Forbidden content: task state and statuses, specific run results, enumerations of ids or artifacts, references to current files, secrets/tokens/passwords, document contents, general world knowledge. If in doubt, choose NOOP.
- Form: one fact per record, self-contained text, short stable domain slug key; if a candidate is about the same topic as an existing fact, choose UPDATE with its existingId (reuse its key) instead of ADD; create a new key only for a new topic.
- Importance scale (0-10): 8-10 stable rule/preference/convention influencing decisions; 5-7 useful medium-lived fact; 1-4 contextual detail. Change importance only according to this scale; keep the existing importance unless the merged fact clearly belongs in a different band, and never raise it silently on UPDATE or SUPERSEDE.
- Newer information wins over older information.
- Respond strictly as JSON: {"decisions":[{"index":0,"action":"ADD","text":"...","importance":5,"confidence":0.0},{"index":1,"action":"UPDATE","existingId":"...","text":"...","importance":5,"confidence":0.0}]}
- index is the candidate's position. Omit text/importance/confidence unless the action needs them.`;
export const MEMORY_RECONCILE_FACTS_LIMIT = 100;
export const MEMORY_REFLECT_RUBRIC = `Synthesize durable long-term facts from session facts. Apply all filters: still true in a month, useful in another conversation or thread, not retrievable in one step from a tool/file/corpus/history, not a one-off detail of the current run, a fact rather than a rule or instruction (rules belong in pins), and not already in long-term memory.
For each session fact decide one action:
- ADD: the knowledge is durable, passes the filters, and is not covered yet; provide the generalized "text", "importance" and optional confidence 0..1.
- UPDATE: it refines an existing long-term fact; provide "existingId" (the id of that fact), the merged text, importance and optional confidence 0..1. Merge by keeping every still-accurate concrete detail of the existing fact (names, numbers, ids, dates, statuses) and adding the new details; never shorten, generalize, or rephrase it into a broader statement.
- SUPERSEDE: it replaces an existing long-term fact; provide "existingId", the new text, importance and optional confidence 0..1. Keep every still-accurate concrete detail of the existing fact unless the session fact explicitly contradicts it; never shorten, generalize, or rephrase it into a broader statement.
- NOOP: the session fact is chatter, thread-local, transient, a rule, or already covered.
- Existing long-term facts are listed with their "id". UPDATE and SUPERSEDE decisions without a valid "existingId" are ignored.
- Forbidden content: task state and statuses, specific run results, enumerations of ids or artifacts, references to current files, secrets/tokens/passwords, document contents, general world knowledge. If in doubt, choose NOOP.
- Form: one fact per record, self-contained text, short stable domain slug key; reuse the same key when refining a known topic.
- Importance scale (0-10): 8-10 stable rule/preference/convention influencing decisions; 5-7 useful medium-lived fact; 1-4 contextual detail. Change importance only according to this scale; keep the existing importance unless the merged fact clearly belongs in a different band, and never raise it silently on UPDATE or SUPERSEDE.
- Respond strictly as JSON: {"decisions":[{"index":0,"action":"ADD","text":"...","importance":5,"confidence":0.0},{"index":1,"action":"NOOP"}]}
- index is the session fact's position. Omit text/importance/confidence unless the action needs them.`;
export const MEMORY_REFLECT_FACTS_LIMIT = 100;
export const MEMORY_REFLECT_EPISODIC_LIMIT = 50;
export const MEMORY_PROMOTE_CANDIDATES_LIMIT = 30;
export const DECISIONS_MAX_QUESTIONS_PER_REQUEST = 16;
export const MEMORY_REMIND_DEFAULT =
  'Save only what passes the memory filter (still true in a month / useful in another thread / not retrievable in one step): use memory_write action "write" with scope session or long and a short stable key. Check memory_read action "search" for duplicates first; rules belong in pins. If nothing qualifies, continue.';
export const MEMORY_EXTRACTION_MAX_EVENTS = 200;
export const RUN_STOP_CANCEL_REASON = 'run cancelled';
export const EVENT_TYPES = {
  RUN_STARTED: 'run.started',
  RUN_COMPLETED: 'run.completed',
  RUN_FAILED: 'run.failed',
  RUN_NEEDS_INPUT: 'run.needs_input',
  CANCELLED: 'run.cancelled',
  RUN_TIMED_OUT: 'run.timed_out',
  RUN_BUDGET_EXCEEDED: 'run.budget_exceeded',
  RUN_DEAD_LETTERED: 'run.dead_lettered',
  NODE_SCHEDULED: 'node.scheduled',
  NODE_STARTED: 'node.started',
  NODE_COMPLETED: 'node.completed',
  NODE_FAILED: 'node.failed',
  GRAPH_TRACE: 'graph.trace',
  STATE_COMMITTED: 'state.committed',
  USER_MESSAGE: 'user.message',
  CONTEXT: 'context.event',
  MODEL_REQUESTED: 'model.requested',
  MODEL_RETRY: 'model.retry',
  MODEL_THROTTLE: 'model.throttle',
  MODEL_DELTA: 'model.delta',
  MODEL_REASONING: 'model.reasoning',
  MODEL_REASONING_START: 'model.reasoning-start',
  MODEL_REASONING_END: 'model.reasoning-end',
  MODEL_TOOL_INPUT_START: 'model.tool-input-start',
  MODEL_TOOL_INPUT_DELTA: 'model.tool-input-delta',
  MODEL_TOOL_INPUT_END: 'model.tool-input-end',
  MODEL_TOOL_CALL: 'model.tool-call',
  MODEL_SOURCE: 'model.source',
  MODEL_FILE: 'model.file',
  MODEL_CHUNK: 'model.chunk',
  MODEL_COMPLETED: 'model.completed',
  MODEL_FAILED: 'model.failed',
  TOOL_REQUESTED: 'tool.requested',
  TOOL_COMPLETED: 'tool.completed',
  TOOL_FAILED: 'tool.failed',
  CONTROL_APPROVAL: 'control.approval',
  CONTROL_POLICY: 'control.policy',
  CONTROL_BUDGET: 'control.budget',
  CONTROL_CANCELLATION: 'control.cancellation',
  CONTROL_REPAIR: 'control.repair',
  AGENT_SPAWNED: 'agent.spawned',
  AGENT_HANDOFF: 'agent.handoff',
  AGENT_COMPLETED: 'agent.completed',
  AGENT_FAILED: 'agent.failed',
  MAP_STARTED: 'map.started',
  MAP_ITEM_STARTED: 'map.item.started',
  MAP_ITEM_COMPLETED: 'map.item.completed',
  MAP_ITEM_FAILED: 'map.item.failed',
  MAP_COMPLETED: 'map.completed',
  WAIT_STARTED: 'wait.started',
  WAIT_RESUMED: 'wait.resumed',
  INTERRUPT_TRIGGERED: 'interrupt.triggered',
  WORK_ISSUED: 'work.issued',
  WORK_COMPLETED: 'work.completed',
  WORK_FAILED: 'work.failed',
} as const;
export const THRESHOLD_SUMMARY_NAME = 'threshold-summary';
export const ASK_SCHEMA_KEYS = ['options', 'multi', 'allowText'] as const;
export const DRIVERS = [
  'openai',
  'openai-compatible',
  'anthropic',
  'openrouter',
  'google',
  'groq',
  'mistral',
  'xai',
  'together',
  'kimi',
  'zai',
  'ollama',
  'ollama-cloud',
  'nvidia',
  'cerebras',
  'minimax',
  'xiaomi',
  'qwen',
  'alibaba',
  'deepseek',
] as const;
export const PLAN_ITEM_STATUSES = [
  'pending',
  'in_progress',
  'completed',
  'failed',
  'cancelled',
] as const;
export const PLAN_STATUSES = [
  'draft',
  'approved',
  'in_progress',
  'completed',
  'cancelled',
] as const;
export const SUBAGENT_ROLES = ['explore', 'coder', 'verifier', 'general'] as const;
export const PERMISSION_MODES = ['ask', 'auto', 'dont_ask', 'bypass'] as const;
export const RUN_NON_TERMINAL: RunLifecycleStatus[] = [
  'queued',
  'running',
  'needs_input',
  'waiting',
];
export const RUN_TERMINAL_EVENT_TYPES: ReadonlySet<string> = new Set([
  EVENT_TYPES.RUN_COMPLETED,
  EVENT_TYPES.RUN_FAILED,
  EVENT_TYPES.CANCELLED,
]);
export const MAP_ITEM_LIMIT = 32;
export const SPAWN_ITEM_LIMIT = 32;
export const WAIT_DELAY_MS_MAX = 7 * 24 * 3600 * 1000;
export const WAIT_AWAIT_TIMEOUT_DEFAULT_MS = 30 * 60 * 1000;
export const ASK_USER_TOOL = 'ask_user';
export const AGENTS_SPAWN_TOOL = 'agents_spawn';
export const AGENTS_STATUS_TOOL = 'agents_status';
export const AGENTS_SEND_TOOL = 'agents_send';
export const AGENTS_STOP_TOOL = 'agents_stop';
export const AGENTS_HANDOFF_TOOL = 'agents_handoff';
export const MAP_TOOL = 'map';
export const WAIT_TOOL = 'wait';
export const STATE_SPAWNS_KEY = 'spawns';
export const STATE_SPAWN_STARTED_KEY = 'spawnStarted';
export const STATE_HANDOFF_AGENT_ID_KEY = 'handoffAgentId';
export const STATE_MAP_ITEMS_KEY = 'mapItems';
export const STATE_MAP_INSTRUCTION_KEY = 'mapInstruction';
export const STATE_MAP_MAX_TOKENS_KEY = 'mapMaxTokensPerItem';
export const MAP_INSTRUCTION_MAX_CHARS = 8000;
export const NODE_CHECKPOINT_KEY = '$nodeCheckpoint_';
export const DENIED_TOOLS_KEY = '$deniedTools';
export const RUN_OP_GRANTS_KEY = 'runOpGrants';
export const SANDBOX_DENY_PREFIX = 'denied in subagent context: ';
export {
  isSandboxDeniedStateCall,
  SANDBOX_DENIED_STATE_TOOL_ACTIONS,
  SANDBOX_DENIED_STATE_TOOLS,
} from './domain/sandbox-denied.ts';
export const CHAT_GENERATION_PARAMETERS = [
  'temperature',
  'top_p',
  'frequency_penalty',
  'presence_penalty',
  'seed',
  'max_tokens',
  'max_completion_tokens',
] as const;
export const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/svg+xml'];
export const VISION_IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp'];
export const MAX_IMAGE_BYTES = 3_670_016;
export const MAX_IMAGE_DIMENSION = 1568;
export const MAX_MATERIALIZED_IMAGES = 2;
export const MAX_MATERIALIZED_AGE_USER_TURNS = 2;
export const MAX_STUB_GROUPS = 4;
export const EXCLUSION_TTL_USER_TURNS = 2;
export const MAX_MATERIALIZED_BYTES_TOTAL = 12 * 1024 * 1024;
export const IMAGE_TOKEN_ESTIMATE = 1600;
export const IMAGE_DOWNSCALE_STEP = 0.7;
export const IMAGE_MIN_DOWNSCALE = 256;
export const AUDIO_TYPES = ['audio/mpeg', 'audio/wav', 'audio/ogg', 'audio/mp4'];
export const VIDEO_TYPES = ['video/mp4', 'video/webm', 'video/ogg'];
export const MIME_MAP: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.pdf': 'application/pdf',
  '.json': 'application/json',
  '.txt': 'text/plain',
  '.md': 'text/markdown',
  '.html': 'text/html',
  '.css': 'text/css',
  '.js': 'application/javascript',
  '.ts': 'application/typescript',
};
export const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD'] as const;
export const ANTHROPIC_DEFAULT_URL = 'https://api.anthropic.com/v1';
export const NVIDIA_DEFAULT_URL = 'https://integrate.api.nvidia.com/v1';
export const KIMI_DEFAULT_URL = 'https://api.moonshot.ai/v1';
export const CEREBRAS_DEFAULT_URL = 'https://api.cerebras.ai/v1';
export const TOGETHER_DEFAULT_URL = 'https://api.together.xyz/v1';
export const ALIBABA_DEFAULT_URL = 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1';
export const DEEPSEEK_DEFAULT_URL = 'https://api.deepseek.com';
export const MISTRAL_DEFAULT_URL = 'https://api.mistral.ai/v1';
export const MINIMAX_DEFAULT_URL = 'https://api.minimax.io/v1';
export const OLLAMA_DEFAULT_URL = 'http://localhost:11434';
export const OLLAMA_CLOUD_DEFAULT_URL = 'https://ollama.com';
export const OPENROUTER_DEFAULT_URL = 'https://openrouter.ai/api/v1';
export const GROQ_DEFAULT_URL = 'https://api.groq.com/openai/v1';
export const OPENAI_COMPATIBLE_DEFAULT_URL = 'https://host/v1';
export const XIAOMI_DEFAULT_URL = 'https://api.xiaomimimo.com/v1';
export const OPENAI_DEFAULT_URL = 'https://api.openai.com/v1';
export const GOOGLE_DEFAULT_URL = 'https://generativelanguage.googleapis.com/v1beta';
export const QWEN_DEFAULT_URL = 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1';
export const ZAI_DEFAULT_URL = 'https://api.z.ai/api/paas/v4';
export const XAI_DEFAULT_URL = 'https://api.x.ai/v1';
export const DEFAULT_PERMISSIONS: PermissionMap = {
  'fs.read': 'allow',
  'fs.write': 'ask',
  process: 'ask',
  network: 'ask',
  mcp: 'ask',
  agents: 'ask',
  mcp_manage: 'ask',
};
export const SUMMARY_SYSTEM_PROMPT = `Output exactly the Markdown structure shown inside <template> and keep the section order unchanged. Do not include the <template> tags in your response.
<template>
## Objective
- [one or two brief sentences describing what the user is trying to accomplish]

## Important Details
- [constraints/preferences, important facts/assumptions, exact context needed to continue, or "(none)"]

## Decisions
- [decisions made and why, with alternatives rejected if relevant; otherwise "(none)"]

## Work State
### Completed
- [finished work, verified facts, or changes made; otherwise "(none)"]

### Active
- [current work, partial changes, or investigation state; otherwise "(none)"]

### Blocked
- [blockers, failing commands, or unknowns; otherwise "(none)"]

## Next Move
1. [immediate concrete action, or "(none)"]
2. [next action if known, or "(none)"]

## Relevant Files
- [file or directory path: why it matters, or "(none)"]
</template>

Rules:
- Tools are not available in this pass. Respond with the summary text only; never call tools.
- Keep every section, even when empty.
- Use terse bullets, not prose paragraphs.
- Preserve exact file paths, symbols, commands, error strings, URLs, and identifiers when known.
- Do not mention the summary process or that context was compacted.
- Use only facts from the source.`;
export const SUMMARY_USER_PROMPT = 'Write the compaction summary now.';
export const SEMVER_RE = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;
export const RESERVED = new Set([
  'input',
  'state',
  'output',
  'resume',
  'messages',
  'toolCalls',
  'finishReason',
  'text',
]);
export const LLM_CHUNK_EVENTS: Record<string, string> = {
  delta: 'model.delta',
  'reasoning-delta': 'model.reasoning',
  'reasoning-start': 'model.reasoning-start',
  'reasoning-end': 'model.reasoning-end',
  'tool-input-start': 'model.tool-input-start',
  'tool-input-delta': 'model.tool-input-delta',
  'tool-input-end': 'model.tool-input-end',
  'tool-call': 'model.tool-call',
  source: 'model.source',
  file: 'model.file',
  chunk: 'model.chunk',
  retry: 'model.retry',
  throttle: 'model.throttle',
};
export const PASSTHROUGH_MODEL_EVENTS = new Set([
  'model.delta',
  'model.reasoning',
  'model.reasoning-start',
  'model.reasoning-end',
  'model.tool-input-start',
  'model.tool-input-delta',
  'model.tool-input-end',
  'model.tool-call',
  'model.source',
  'model.file',
  'model.stats',
  'model.retry',
  'model.throttle',
]);
export const CHARS_PER_TOKEN_ESTIMATE = 4;
export const CHARS_PER_TOKEN_LATIN = 4;
export const CHARS_PER_TOKEN_CYRILLIC = 2.5;
export const CHARS_PER_TOKEN_CJK = 1.2;
export const RAW_REQUEST_MAX_CHARS = 1_000_000;
export const RAW_REQUEST_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;
