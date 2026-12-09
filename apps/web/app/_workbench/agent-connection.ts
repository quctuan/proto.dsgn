import type { AgentInfo } from '@open-design/contracts';
import { discoverLocalBridge } from '../../src/runtime/local-ai-bridge';
import { requestLocalBridge } from '../../src/runtime/local-ai-companion';
import { defaultWorkbenchModel, isWorkbenchAgent, workbenchAgentStatus, type WorkbenchAgentId, type WorkbenchModelChoice } from './agent-options';
import type { LocalBridgeTransport } from './agent-run';

const LOCAL_AGENT_PLACEHOLDERS: readonly Pick<AgentInfo, 'id' | 'name' | 'bin'>[] = [
  { id: 'codex', name: 'Codex', bin: 'codex' },
  { id: 'claude', name: 'Claude Code', bin: 'claude' },
  { id: 'antigravity', name: 'Antigravity', bin: 'antigravity' },
];

export function buildCloudAgentList(localAgents: AgentInfo[], aiAvailable: boolean, desktop = false): AgentInfo[] {
  const byId = new Map<string, AgentInfo>();
  for (const agent of localAgents) byId.set(agent.id, agent);
  const merged: AgentInfo[] = LOCAL_AGENT_PLACEHOLDERS.map((placeholder) => {
    const found = byId.get(placeholder.id);
    return found ?? { ...placeholder, available: false, models: [] };
  });
  if (!desktop) merged.push({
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

export async function probeCloudLocalBridge(desktop = false): Promise<{
  agents: AgentInfo[];
  transport: LocalBridgeTransport | null;
}> {
  if (desktop) {
    const transport = { transport: 'direct', baseUrl: '' } as const;
    const response = await requestLocalBridge('/api/workbench/bridge-agents', transport, { signal: AbortSignal.timeout(15_000) });
    const payload = response.ok ? await response.json() as { ok?: boolean; agents?: AgentInfo[] } : null;
    return payload?.ok && Array.isArray(payload.agents)
      ? { agents: payload.agents, transport }
      : { agents: [], transport: null };
  }
  const local = await discoverLocalBridge();
  return local.reachable && local.transport
    ? { agents: local.agents ?? [], transport: { transport: local.transport, baseUrl: local.baseUrl } }
    : { agents: [], transport: null };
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
