import type { ComposerOptions } from './agent-composer';

const KEY_PREFIX = 'proto.dsgn:initial-prompt:';
const MAX_AGE_MS = 5 * 60 * 1000;

export interface StashedInitialPrompt {
  message: string;
  options: ComposerOptions;
  newProject: true;
}

interface StoredInitialPrompt {
  message: string;
  options: Omit<ComposerOptions, 'files'>;
  createdAt: number;
}

const memoryFiles = new Map<string, File[]>();

export function stashInitialProjectPrompt(
  projectId: string,
  payload: { message: string; options: ComposerOptions },
): void {
  const { files, ...serializable } = payload.options;
  if (files.length > 0) {
    memoryFiles.set(projectId, files);
  }
  const record: StoredInitialPrompt = {
    message: payload.message,
    options: serializable,
    createdAt: Date.now(),
  };
  try {
    window.sessionStorage.setItem(KEY_PREFIX + projectId, JSON.stringify(record));
  } catch {
    // sessionStorage unavailable
  }
}

export function consumeInitialProjectPrompt(projectId: string): StashedInitialPrompt | null {
  const files = memoryFiles.get(projectId) ?? [];
  memoryFiles.delete(projectId);
  let raw: string | null = null;
  try {
    raw = window.sessionStorage.getItem(KEY_PREFIX + projectId);
    if (raw !== null) window.sessionStorage.removeItem(KEY_PREFIX + projectId);
  } catch {
    return null;
  }
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<StoredInitialPrompt>;
    if (
      typeof parsed.message !== 'string' ||
      !parsed.message.trim() ||
      !parsed.options ||
      typeof parsed.createdAt !== 'number' ||
      Date.now() - parsed.createdAt > MAX_AGE_MS
    ) {
      return null;
    }
    return {
      message: parsed.message,
      options: { ...parsed.options, files },
      newProject: true,
    };
  } catch {
    return null;
  }
}
