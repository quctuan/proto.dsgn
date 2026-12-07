import type { AgentExecutionProvider, AgentInfo } from '@open-design/contracts';

export type WorkbenchAgentId = AgentExecutionProvider;

export const workbenchAgents = {
  codex: 'Codex',
  claude: 'Claude Code',
  antigravity: 'Antigravity',
  api: 'Cloud API',
} satisfies Record<WorkbenchAgentId, string>;

export const defaultWorkbenchAgent: WorkbenchAgentId = 'codex';

export function isWorkbenchAgent(value: unknown): value is WorkbenchAgentId {
  return typeof value === 'string' && Object.hasOwn(workbenchAgents, value);
}

export function workbenchAgentStatus(agents: AgentInfo[] | null, id: WorkbenchAgentId) {
  if (!agents) return 'checking';
  const agent = agents.find(item => item.id === id);
  if (!agent?.available) return 'unavailable';
  return agent.authStatus === 'missing' ? 'signed-out' : 'ready';
}

export type WorkbenchModelChoice = {
  agentId: WorkbenchAgentId;
  modelId: string;
  reasoning: string;
  serviceTier: string;
};

export const defaultWorkbenchModel = (agentId: WorkbenchAgentId = defaultWorkbenchAgent): WorkbenchModelChoice => ({
  agentId, modelId: '', reasoning: '', serviceTier: '',
});

export function getWorkbenchModelOptions(agents: AgentInfo[] | null, choice: WorkbenchModelChoice) {
  const agent = agents?.find(item => item.id === choice.agentId);
  const models = (agent?.models ?? []).filter(item => item.id !== 'default' && item.enabled !== false);
  const model = models.find(item => item.id === choice.modelId);
  const reasoning = (model?.reasoningOptions ?? agent?.reasoningOptions ?? [])
    .filter(item => item.id !== 'default' && item.enabled !== false);
  const serviceTiers = (model?.serviceTierOptions ?? []).filter(item => item.enabled !== false);
  return { models, model, reasoning, serviceTiers };
}
