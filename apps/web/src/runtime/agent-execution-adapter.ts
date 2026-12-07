import {
  formatElementScopedPrompt,
  type AgentEditTaskInput,
  type AgentExecutionAdapter,
  type AgentExecutionProvider,
  type AgentStreamEvent,
} from '@open-design/contracts';

export interface LocalCliDispatchSink {
  dispatchPrompt: (formattedPrompt: string, input: AgentEditTaskInput) => Promise<void> | void;
  cancelTask?: (taskId: string) => Promise<void> | void;
}

/**
 * Phase 1 Local CLI Driver implementing `AgentExecutionAdapter`.
 * Formats element-scoped or annotation-scoped tasks into structured Markdown
 * and routes execution through the active Workbench / Daemon CLI transport
 * (Codex / Claude Code / Antigravity) without coupling UI components to CLI internals.
 */
export class LocalCLIDriver implements AgentExecutionAdapter {
  readonly mode = 'local-cli' as const;
  private readonly sink: LocalCliDispatchSink;
  private readonly defaultProvider: AgentExecutionProvider;
  private readonly activeTasks = new Set<string>();

  constructor(sink: LocalCliDispatchSink, defaultProvider: AgentExecutionProvider = 'codex') {
    this.sink = sink;
    this.defaultProvider = defaultProvider;
  }

  async *runEditTask(input: AgentEditTaskInput): AsyncIterable<AgentStreamEvent> {
    const taskId = input.taskId ?? `local-cli-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const provider = input.provider ?? this.defaultProvider;
    this.activeTasks.add(taskId);

    yield { type: 'started', taskId, mode: this.mode, provider };

    const formatted = input.selectedElement
      ? formatElementScopedPrompt(input.prompt, input.selectedElement)
      : input.prompt.trim();

    try {
      await this.sink.dispatchPrompt(formatted, { ...input, taskId, provider });
      if (!this.activeTasks.has(taskId)) {
        return;
      }
      yield { type: 'completed', taskId, summary: 'Dispatched to local CLI agent.' };
    } catch (err) {
      yield {
        type: 'error',
        taskId,
        message: err instanceof Error ? err.message : 'Failed to dispatch edit task.',
      };
    } finally {
      this.activeTasks.delete(taskId);
    }
  }

  async cancel(taskId: string): Promise<void> {
    this.activeTasks.delete(taskId);
    await this.sink.cancelTask?.(taskId);
  }
}

export function createLocalCliAgentAdapter(
  sink: LocalCliDispatchSink,
  defaultProvider: AgentExecutionProvider = 'codex',
): AgentExecutionAdapter {
  return new LocalCLIDriver(sink, defaultProvider);
}
