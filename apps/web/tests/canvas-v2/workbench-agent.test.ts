import { afterEach, describe, expect, it, vi } from 'vitest';
import { runWorkbenchAgent } from '../../app/_workbench/agent-run';
import type { WorkbenchAgentId } from '../../app/_workbench/agent-options';
import { streamViaDaemon } from '../../src/providers/daemon';
import { uploadProjectFiles } from '../../src/providers/registry';

vi.mock('../../src/providers/daemon', () => ({ streamViaDaemon: vi.fn() }));
vi.mock('../../src/providers/registry', () => ({ uploadProjectFiles: vi.fn() }));

afterEach(() => vi.resetAllMocks());

describe('Workbench agent transport', () => {
  it.each(['codex', 'claude', 'antigravity'] as const)('routes the turn to %s', async (agentId: WorkbenchAgentId) => {
    vi.mocked(uploadProjectFiles).mockResolvedValue({ uploaded: [], failed: [] });
    vi.mocked(streamViaDaemon).mockImplementation(async options => {
      options.onRunStatus?.('succeeded');
      options.handlers.onDone('Updated the design.');
    });
    const controller = new AbortController();
    const model = agentId === 'codex' ? { id: 'gpt-6.2-sol', label: 'GPT-6.2-Sol', detail: 'Codex' } : { id: '', label: 'Auto', detail: '' };
    const reasoning = agentId === 'codex' ? 'high' : undefined;
    const serviceTier = agentId === 'codex' ? 'priority' : undefined;

    const result = await runWorkbenchAgent(
      { id: 'project', conversationId: 'conversation', synced: { 'src/App.tsx': '<main />' } },
      {
        id: 'turn', message: 'Update the card.', mentions: [], context: [],
        options: { agentId, mode: 'Build', model, reasoning, serviceTier, skill: null, files: [] },
      },
      [], controller.signal, controller.signal, vi.fn(),
    );

    expect(streamViaDaemon).toHaveBeenCalledWith(expect.objectContaining({
      agentId, conversationId: 'conversation', model: model.id || null, reasoning: reasoning ?? null, serviceTier: serviceTier ?? null, sessionMode: 'design',
    }));
    expect(result).toMatchObject({ status: 'succeeded', text: 'Updated the design.' });
  });
});
