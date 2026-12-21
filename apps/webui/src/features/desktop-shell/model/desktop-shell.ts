import { listen } from '@tauri-apps/api/event';
import type { AgentAvatarEmoji, AgentAvatarMode } from '@/entities/agent';
import { env } from '@/shared/config/env';

export interface AgentMenuAgentPayload {
  agentId: string;
  name: string;
  role: string;
  color?: string | null;
  avatar?: string | null;
  avatarMode?: AgentAvatarMode | null;
  avatarEmoji?: AgentAvatarEmoji | null;
}

export interface AgentMenuOrgPayload {
  orgId: string;
  name: string;
  agents: AgentMenuAgentPayload[];
}

export interface AgentMenuPayload {
  orgs: AgentMenuOrgPayload[];
}

export interface AssistantWindowTarget {
  orgId: string;
  agentId: string;
}

export interface OpenAgentInMainPayload {
  orgId: string;
  agentId: string;
  threadId: string | null;
}

export async function openAgentWindow(orgId: string, agentId: string): Promise<void> {
  if (!env.isTauri) {
    return;
  }
  const { invoke } = await import('@tauri-apps/api/core');
  await invoke('open_agent_window', { orgId, agentId });
}

export async function setDesktopAgentMenu(payload: AgentMenuPayload): Promise<void> {
  if (!env.isTauri) {
    return;
  }
  const { invoke } = await import('@tauri-apps/api/core');
  await invoke('set_agent_menu', { payload });
}

export async function getAgentDirectory(): Promise<AgentMenuPayload> {
  if (!env.isTauri) {
    return { orgs: [] };
  }
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<AgentMenuPayload>('get_agent_menu_directory');
}

export async function rebindAssistantWindow(orgId: string, agentId: string): Promise<void> {
  if (!env.isTauri) {
    return;
  }
  const { invoke } = await import('@tauri-apps/api/core');
  await invoke('set_assistant_window_target', { orgId, agentId });
}

export async function assistantWindowTarget(): Promise<AssistantWindowTarget | null> {
  if (!env.isTauri) {
    return null;
  }
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<AssistantWindowTarget | null>('assistant_window_target');
}

export async function focusMainWindow(): Promise<void> {
  if (!env.isTauri) {
    return;
  }
  const { invoke } = await import('@tauri-apps/api/core');
  await invoke('focus_main_window');
}

export async function openAgentInMain(
  orgId: string,
  agentId: string,
  threadId: string | null,
): Promise<void> {
  if (!env.isTauri) {
    return;
  }
  const { invoke } = await import('@tauri-apps/api/core');
  await invoke('open_agent_in_main', { orgId, agentId, threadId });
}

export async function closeCurrentDesktopWindow(): Promise<void> {
  if (!env.isTauri) {
    return;
  }
  const { getCurrentWindow } = await import('@tauri-apps/api/window');
  await getCurrentWindow().close();
}

export async function subscribeOpenAgentInMain(
  listener: (payload: OpenAgentInMainPayload) => void,
): Promise<() => void> {
  if (!env.isTauri) {
    return () => undefined;
  }
  return listen<OpenAgentInMainPayload>('harnesys://open-agent-in-main', (event) => {
    listener(event.payload);
  });
}
