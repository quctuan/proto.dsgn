import type { AgentInfo } from '@open-design/contracts';
import type { SupabaseClient } from '@supabase/supabase-js';
import { fetchDirectBridgeAgents, getExistingBridgeChannelId, probeLocalBridge, probeRelayBridge } from '../../src/runtime/local-ai-bridge';
import { defaultWorkbenchModel, isWorkbenchAgent, workbenchAgentStatus, type WorkbenchAgentId, type WorkbenchModelChoice } from './agent-options';
import type { LocalBridgeTransport } from './agent-run';

const LOCAL_AGENT_PLACEHOLDERS: readonly Pick<AgentInfo, 'id' | 'name' | 'bin'>[] = [
  { id: 'codex', name: 'Codex', bin: 'codex' },
  { id: 'claude', name: 'Claude Code', bin: 'claude' },
  { id: 'antigravity', name: 'Antigravity', bin: 'antigravity' },
];

export function buildCloudAgentList(localAgents: AgentInfo[], aiAvailable: boolean): AgentInfo[] {
  const byId = new Map<string, AgentInfo>();
  for (const agent of localAgents) byId.set(agent.id, agent);
  const merged: AgentInfo[] = LOCAL_AGENT_PLACEHOLDERS.map((placeholder) => {
    const found = byId.get(placeholder.id);
    return found ?? { ...placeholder, available: false, models: [] };
  });
  merged.push({
    id: 'api',
    name: 'Cloud API',
    bin: '',
    available: aiAvailable,
    models: aiAvailable ? [{ id: 'gpt-5-mini', label: 'Cloud Default' }] : [],
  });
  return merged;
}

export function resolvePreferredModelChoice(
  agents: AgentInfo[],
  current: WorkbenchModelChoice,
  cloud: boolean,
): WorkbenchModelChoice {
  const priority: WorkbenchAgentId[] = cloud
    ? ['codex', 'claude', 'antigravity', 'api']
    : ['codex', 'claude', 'antigravity'];
  let targetAgent = current.agentId;
  if (workbenchAgentStatus(agents, targetAgent) !== 'ready') {
    const ready = priority.find((id) => workbenchAgentStatus(agents, id) === 'ready');
    if (ready) targetAgent = ready;
  }
  const agent = agents.find((item) => item.id === targetAgent);
  const models = (agent?.models ?? []).filter((item) => item.id !== 'default' && item.enabled !== false);
  const hasCurrentModel = targetAgent === current.agentId && Boolean(current.modelId) && models.some((item) => item.id === current.modelId);
  const nextModelId = hasCurrentModel ? current.modelId : (models[0]?.id ?? '');
  if (targetAgent === current.agentId && nextModelId === current.modelId) {
    return current;
  }
  return {
    agentId: targetAgent,
    modelId: nextModelId,
    reasoning: '',
    serviceTier: '',
  };
}

export async function probeCloudLocalBridge(supabase?: SupabaseClient): Promise<{
  agents: AgentInfo[];
  transport: LocalBridgeTransport | null;
}> {
  const direct = await probeLocalBridge({ cloudMode: true, timeoutMs: 1_500 });
  if (direct.reachable) {
    const directAgents = await fetchDirectBridgeAgents({ origin: direct.baseUrl, timeoutMs: 4_000 });
    if (directAgents !== null) {
      return {
        agents: directAgents,
        transport: { transport: 'direct', baseUrl: direct.baseUrl },
      };
    }
  }
  if (supabase) {
    const channelId = getExistingBridgeChannelId();
    if (channelId) {
      const relay = await probeRelayBridge({ supabase, channelId, timeoutMs: 4_000 });
      if (relay.reachable) {
        return {
          agents: relay.agents ?? [],
          transport: { transport: 'relay' },
        };
      }
    }
  }
  return { agents: [], transport: null };
}

export function readWorkbenchModel(cloud: boolean): WorkbenchModelChoice {
  try {
    const stored = JSON.parse(localStorage.getItem('proto.dsgn:model') ?? 'null');
    const agentId = stored?.agentId ?? localStorage.getItem('proto.dsgn:agent');
    if (isWorkbenchAgent(agentId) && (cloud || agentId !== 'api')) {
      return {
        agentId,
        modelId: typeof stored?.modelId === 'string' ? stored.modelId : '',
        reasoning: typeof stored?.reasoning === 'string' ? stored.reasoning : '',
        serviceTier: typeof stored?.serviceTier === 'string' ? stored.serviceTier : '',
      };
    }
  } catch { /* The preference is optional. */ }
  return defaultWorkbenchModel();
}

export function storeWorkbenchModel(choice: WorkbenchModelChoice) {
  try { localStorage.setItem('proto.dsgn:model', JSON.stringify(choice)); } catch { /* Session choice still works. */ }
}
