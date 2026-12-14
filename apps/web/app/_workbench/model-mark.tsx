import { AgentIcon } from '../../src/components/AgentIcon';
import { modelProviderIconSrc } from '../../src/components/modelProviderIcon';
import type { WorkbenchAgentId } from './agent-options';

export function ModelMark({ agent, model, size = 16 }: {
  agent: WorkbenchAgentId;
  model?: string;
  size?: number;
}) {
  const src = modelProviderIconSrc(model) ?? (agent === 'codex' ? '/model-icons/openai.svg' : null);
  if (!src) return <AgentIcon id={agent} size={size} />;
  return <img src={src} width={size} height={size} alt="" style={{
    filter: src === '/model-icons/openai.svg' || src === '/model-icons/x.svg' ? 'brightness(0) invert(1)' : undefined,
  }} />;
}
