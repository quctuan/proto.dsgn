import {
  formatElementScopedPrompt,
  type AgentEditTaskInput,
  type AgentExecutionAdapter,
  type AgentStreamEvent,
} from '@open-design/contracts';
import { cloudJson, cloudRequest } from './workbench-cloud';

/** Runs provider requests through the authenticated, quota-limited Workbench API. */
export class CloudAPIDriver implements AgentExecutionAdapter {
  readonly mode = 'cloud-sandbox' as const;
  private readonly tasks = new Map<string, AbortController>();

  constructor(private readonly revision: number, private readonly chatMode: 'Build' | 'Ask' | 'Plan') {}

  async *runEditTask(input: AgentEditTaskInput): AsyncGenerator<AgentStreamEvent> {
    const taskId = input.taskId ?? crypto.randomUUID();
    if (this.tasks.has(taskId)) {
      yield { type: 'error', taskId, message: 'This edit is already running.' };
      return;
    }
    const controller = new AbortController();
    this.tasks.set(taskId, controller);
    try {
      yield { type: 'started', taskId, mode: this.mode, provider: 'api' };
      const prompt = input.selectedElement ? formatElementScopedPrompt(input.prompt, input.selectedElement) : input.prompt;
      controller.signal.throwIfAborted();
      const request = cloudJson('POST', { revision: this.revision, mode: this.chatMode, prompt });
      const result = await cloudRequest<{ files: Record<string, string>; summary: string }>(
        'run', { project: input.projectId }, { ...request, signal: controller.signal },
      );
      for (const [filePath, content] of Object.entries(result.files)) {
        if (controller.signal.aborted) return;
        yield { type: 'file-updated', taskId, filePath, content };
      }
      if (!controller.signal.aborted) yield { type: 'completed', taskId, summary: result.summary };
    } catch (error) {
      if (!controller.signal.aborted) {
        yield { type: 'error', taskId, message: error instanceof Error ? error.message : 'Could not complete the cloud edit.' };
      }
    } finally {
      this.tasks.delete(taskId);
    }
  }

  async cancel(taskId: string) {
    this.tasks.get(taskId)?.abort();
  }
}
