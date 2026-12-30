export type {
  AgentHook,
  AgentHookEffect,
  AgentHookEvent,
  HookHandlerSpec,
  HookRun,
  HookRunStatus,
} from '@harnesys/contracts';
export type {
  KnowledgeHit,
  MemoryRecord,
  MemoryRecordSource,
  PackAssignment,
  PackCatalogEntry,
  PackConfig,
  PackOverride,
  PinRecord,
  PinSource,
  SemanticScope,
  ToolCatalogEntry as ProjectTool,
} from 'harnesys';
export type { PermissionMode } from 'harnesys/domain';
export { PERMISSION_MODES } from 'harnesys/domain';
export type {
  AgentBudget,
  AgentGraph,
  AgentGraphLayout,
  AgentGraphPosition,
  AgentGraphRankdir,
  AgentRecord,
  BudgetPolicy,
} from './src/agent.ts';
export {
  agentChangeDisplayValue,
  agentChangeFields,
  agentChangeListDelta,
  agentChangeRecordChanges,
  agentChangeWorkspaceText,
} from './src/agent-change/fields.ts';
export {
  agentChangeBudgetChanges,
  agentChangeExposureChanges,
  agentChangeModeChanges,
  agentChangePluginChanges,
  agentChangeSourceLevelChanges,
} from './src/agent-change/formatters.ts';
export type {
  AgentChangeBudgetChange,
  AgentChangeExposureChange,
  AgentChangeField,
  AgentChangeFieldKind,
  AgentChangeListDelta,
  AgentChangeModeChange,
  AgentChangeModeField,
  AgentChangeModeKind,
  AgentChangePluginChange,
  AgentChangeRecordEntry,
  AgentChangeSourceLevelChange,
} from './src/agent-change/types.ts';
export {
  type AgentChangeSummaryLine,
  type AgentChangeWakeInput,
  type AgentChangeWakeOutcome,
  agentChangeSummaryLines,
  agentChangeWakeText,
} from './src/agent-change-event.ts';
export { defaultAgentCompaction } from './src/agent-runtime-defaults.ts';
export * from './src/artifacts.ts';
export { BACKGROUND_AGENT_ORIGIN } from './src/background-report.ts';
export type {
  AgentCapabilitiesView,
  AgentCapabilityIssue,
  AgentCapabilityRegistryEntry,
  AgentToolsSummary,
} from './src/capabilities.ts';
export type {
  CapabilityMechanism,
  CatalogDriver,
  DiscoveredModel,
  DiscoveredModelView,
  Driver,
  DriverEndpoint,
  Effort,
  IncompleteField,
  Modality,
  ModelArchitecture,
  ModelFeature,
  ModelFields,
  ModelHints,
  ModelKind,
  ModelOrigin,
  ModelPricing,
  ModelPricingOverride,
  ModelRateLimits,
  ModelRecord,
  ModelTopProvider,
  SpeechConfig,
  SpeechResponseFormat,
  SpeechVoice,
  StudioCatalog,
  StudioModel,
  StudioModelView,
} from './src/catalog.ts';
export {
  DRIVERS,
  driverMechanism,
  EFFORTS,
  INCOMPLETE_FIELDS,
  isDriver,
  isEffort,
  isModelKind,
  isModelKindSupported,
  MODALITIES,
  MODEL_FEATURES,
  MODEL_KINDS,
  modelKindFromOutputModalities,
  SPEECH_RESPONSE_FORMATS,
  SUPPORTED_MODEL_KINDS,
} from './src/catalog.ts';
export * from './src/desk-events.ts';
export * from './src/discovery.ts';
export { isIssueWakeText, threadWakeView } from './src/event-legacy.ts';
export type {
  ThreadEventField,
  ThreadEventInput,
  ThreadEventKind,
  ThreadEventNote,
  ThreadEventView,
} from './src/event-prompt.ts';
export { parseThreadEventText, THREAD_EVENT_KINDS, threadEventText } from './src/event-prompt.ts';
export * from './src/events-watch.ts';
export * from './src/feeds.ts';
export type {
  GitBranch,
  GitCheckoutRequest,
  GitCommitAuthor,
  GitCommitDetail,
  GitCommitFileChange,
  GitCommitSummary,
  GitCreateBranchRequest,
  GitDiffResponse,
  GitFileStatus,
  GitFileStatusMap,
  GitFileStatusResponse,
  GitHeadCommit,
  GitMachineInfo,
  GitOrgFileStatus,
  GitSourceSummary,
  GitStatusBase,
  GitStatusCounts,
  GitStatusResponse,
} from './src/git.ts';
export {
  COMMIT_MESSAGE_DELTA_EVENT,
  COMMIT_MESSAGE_DONE_EVENT,
  type CommitMessageDelta,
  countGitFileStatuses,
} from './src/git.ts';
export * from './src/git-hooks.ts';
export type {
  AgentContextSettings,
  AgentGenerationSettings,
  AgentProjectPaths,
  PortRef,
  ToolOutputSettings,
} from './src/harnesys-bridge.ts';
export {
  DEFAULT_TOOL_OUTPUT_HEAD_CHARS,
  DEFAULT_TOOL_OUTPUT_MAX_CHARS,
  DEFAULT_TOOL_OUTPUT_TAIL_CHARS,
  filterGenerationSettings,
  programOf,
  segmentCommand,
  THRESHOLD_SUMMARY_NAME,
  withChatGenerationParameters,
} from './src/harnesys-bridge.ts';
export {
  HIDDEN_PROMPT_TAG,
  hiddenPromptBlock,
  isHiddenPromptOnly,
  stripHiddenPrompts,
} from './src/hidden-prompt.ts';
export type {
  AskPayload,
  ConfirmPayload,
  HitlPayload,
  PermissionPayload,
} from './src/hitl-payload.ts';
export { payloadForSource } from './src/hitl-payload.ts';
export * from './src/issue.ts';
export * from './src/issue-prompt.ts';
export type {
  KnowledgeFileRecord,
  KnowledgeFileStatus,
  KnowledgeFilesByStatus,
  KnowledgeIndexState,
  KnowledgeIndexStatus,
  KnowledgeRootRecord,
  KnowledgeSearchError,
  KnowledgeSearchHit,
  KnowledgeSearchResponse,
  KnowledgeSettings,
  KnowledgeSourceIndexConfig,
  KnowledgeStats,
  MemorySearchBackend,
  UpsertKnowledgeRootRequest,
  UpsertKnowledgeSettingsRequest,
} from './src/knowledge.ts';
export type { AgentMode, ModeOpGate, ModeOpPermissions, ModePreset } from './src/modes.ts';
export {
  ASK_MODE,
  DEFAULT_MODE,
  DEFAULT_MODE_ID,
  effectiveMode,
  isModeId,
  MODE_ID_RE,
  modeFromPreset,
  PLAN_PACK_ID,
  resolveModeId,
} from './src/modes.ts';
export * from './src/org-machine.ts';
export * from './src/org-types.ts';
export * from './src/plan-types.ts';
export type {
  AddPluginRegistryRequest,
  ApprovePluginServerRequest,
  CatalogInstallSource,
  ComponentOrigin,
  ComponentSource,
  ComponentStatus,
  GrantClass,
  InstallPluginRequest,
  PluginCatalogEntry,
  PluginCompatSummary,
  PluginComponentSummary,
  PluginDiagnostic,
  PluginGrantSelection,
  PluginKind,
  PluginListItem,
  PluginMutationResponse,
  PluginName,
  PluginOptionValue,
  PluginRecord,
  PluginRegistryKind,
  PluginRegistrySummary,
  PluginSourceFormat,
  PluginSummary,
  RemovePluginRequest,
  SetPluginGrantsRequest,
  SetPluginOptionRequest,
} from './src/plugin.ts';
export type {
  CreateProjectSkillRequest,
  ProjectMcpConfigServer,
  ProjectMcpServer,
  ProjectMcpTransport,
  ProjectSkill,
  UpsertProjectMcpServerRequest,
} from './src/project-config.ts';
export * from './src/project-files.ts';
export * from './src/project-types.ts';
export {
  PROMPT_ENHANCE_DELTA_EVENT,
  PROMPT_ENHANCE_DONE_EVENT,
  type PromptEnhanceDelta,
} from './src/prompt-enhance.ts';
export type {
  ImportProvidersRequest,
  ImportProvidersSummary,
  ProviderExportBundle,
  ProviderExportEntry,
  ProviderExportModel,
  ProviderModelProbeInput,
  ProviderModelProbeResult,
  ProviderModelPublic,
  ProviderPublic,
  ProviderRecord,
} from './src/provider.ts';
export {
  isScheduledHumanText,
  SCHEDULE_HUMAN_ORIGIN,
  scheduledTaskName,
  visibleScheduledText,
} from './src/schedule-prompt.ts';
export * from './src/semver.ts';
export type {
  TerminalSessionOrigin,
  TerminalSessionRecord,
  TerminalWatchEvent,
} from './src/terminal.ts';
export { isTextAttachment } from './src/text-attachment.ts';
export type {
  ThreadContextFile,
  ThreadHistoryMode,
  ThreadMemberRef,
  ThreadParticipantRef,
  ThreadPolicy,
} from './src/thread';
export type {
  AcceptedRunResponse,
  CompactThreadResponse,
  CompactThreadSkipReason,
  Event,
  RequestPlan,
  RequestSection,
  RunAcceptedResponse,
  SessionEvent,
  SessionEventType,
  Snapshot,
  StoredMessageReason,
  StoredMessageResponse,
  ThreadActiveRun,
  ThreadAgentRef,
  ThreadKind,
  ThreadLastError,
  ThreadOrigin,
  ThreadRecord,
  ThreadSummary,
} from './src/thread.ts';
export {
  COMPACT_FAILED_FALLBACK,
  DEFAULT_CONTEXT_FILES,
  THREAD_KINDS,
  threadsForAgent,
} from './src/thread.ts';
export type { TranscriptItem } from './src/transcript.ts';
export { toTranscript } from './src/transcript.ts';
export type {
  TriggerTaskField,
  TriggerTaskNote,
  TriggerTaskView,
} from './src/trigger-prompt.ts';
export { parseTriggerTaskText, TRIGGER_HUMAN_ORIGIN } from './src/trigger-prompt.ts';
export { WEBHOOK_HUMAN_ORIGIN } from './src/webhook-prompt.ts';
export type {
  HostNetworkAddress,
  HostNetworkResponse,
  HostNodeStatus,
  IdeTabKind,
  PersistedFileRef,
  PersistedIdeGroup,
  PersistedIdeTab,
  PersistedIdeWorkspace,
  ProjectRecord,
  WindowBootstrap,
  WindowBootstrapHost,
  WindowDesk,
  WindowDesksByOrg,
} from './src/window-desk.ts';
export * from './src/workspace-ref.ts';
