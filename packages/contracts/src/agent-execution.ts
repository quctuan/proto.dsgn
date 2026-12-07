/**
 * Shared Agent Execution Adapter contract (PRD-v1 / TECH-ARCH-v1 §7).
 * Decouples visual editing & UI annotation surfaces in apps/web from the
 * underlying AI backend so Phase 1 (Local CLI Driver) and Phase 2 (Cloud
 * Sandbox / API Driver) share one identical frontend contract.
 */

export type AgentExecutionMode = 'local-cli' | 'cloud-sandbox';

export type AgentExecutionProvider = 'codex' | 'claude' | 'antigravity' | 'api';

export interface ElementContextPayload {
  /** Stable source-mapped JSX OID (`filePath:start:end`) when available. */
  oid?: string;
  filePath: string;
  lineRange?: [number, number];
  tagName: string;
  componentName?: string;
  cssSelector?: string;
  tailwindClasses: string[];
  jsxSnippet?: string;
  textPreview?: string;
  computedStyles?: Record<string, string>;
  boundingBox?: { x: number; y: number; width: number; height: number };
  dynamicFlags?: string[];
}

export interface AgentAnnotationPayload {
  id: string;
  status: 'open' | 'in_progress' | 'resolved';
  mode: 'element' | 'area' | 'text';
  note: string;
  target: ElementContextPayload & {
    selectedText?: string;
    viewport?: { width: number; height: number; route: string };
  };
  createdAt: number;
}

export interface AgentEditTaskInput {
  taskId?: string;
  projectId: string;
  prompt: string;
  selectedElement?: ElementContextPayload;
  annotations?: AgentAnnotationPayload[];
  provider?: AgentExecutionProvider;
}

export type AgentStreamEvent =
  | { type: 'started'; taskId: string; mode: AgentExecutionMode; provider: AgentExecutionProvider }
  | { type: 'delta'; taskId: string; text: string }
  | { type: 'file-updated'; taskId: string; filePath: string; content?: string }
  | { type: 'completed'; taskId: string; summary?: string }
  | { type: 'error'; taskId: string; message: string };

export interface AgentExecutionAdapter {
  readonly mode: AgentExecutionMode;
  runEditTask(input: AgentEditTaskInput): AsyncIterable<AgentStreamEvent>;
  cancel(taskId: string): Promise<void>;
}

/**
 * Formats an ElementContextPayload + user prompt into a deterministic,
 * agent-ready Markdown handoff block used by both LocalCLIDriver and Copy-for-Agent.
 */
export function formatElementScopedPrompt(
  prompt: string,
  element: ElementContextPayload,
): string {
  const lines: string[] = [];
  const headerTag = element.componentName
    ? `<${element.componentName}> (<${element.tagName}>)`
    : `<${element.tagName}>`;
  const loc = element.lineRange
    ? `${element.filePath} (lines ${element.lineRange[0]}–${element.lineRange[1]})`
    : element.filePath;

  lines.push(`### Element-Scoped Visual Edit`);
  lines.push(`- **Target:** ${headerTag}`);
  lines.push(`- **Source:** \`${loc}\``);
  if (element.oid) {
    lines.push(`- **OID:** \`${element.oid}\``);
  }
  if (element.tailwindClasses.length > 0) {
    lines.push(`- **Classes:** \`${element.tailwindClasses.join(' ')}\``);
  }
  if (element.dynamicFlags && element.dynamicFlags.length > 0) {
    lines.push(`- **Dynamic Flags:** ${element.dynamicFlags.join(', ')}`);
  }
  if (element.computedStyles && Object.keys(element.computedStyles).length > 0) {
    const summary = Object.entries(element.computedStyles)
      .filter(([, v]) => Boolean(v))
      .slice(0, 8)
      .map(([k, v]) => `${k}: ${v}`)
      .join('; ');
    if (summary) {
      lines.push(`- **Computed:** \`${summary}\``);
    }
  }
  if (element.jsxSnippet) {
    lines.push('');
    lines.push('```tsx');
    lines.push(element.jsxSnippet.trim());
    lines.push('```');
  }
  lines.push('');
  lines.push(
    'Keep unrelated elements and layout interactions intact. Prefer clean Tailwind utility classes over inline styles.',
  );
  if (prompt.trim()) {
    lines.push('');
    lines.push(`**Requested change:** ${prompt.trim()}`);
  }
  return lines.join('\n');
}
