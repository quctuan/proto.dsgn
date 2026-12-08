export const WORKBENCH_COMPANION_PATH = '/api/workbench/bridge-companion';

export const WORKBENCH_COMPANION_ENDPOINTS = {
  '/api/workbench/bridge-health': 'GET',
  '/api/workbench/bridge-agents': 'GET',
  '/api/workbench/codex-login': 'POST',
  '/api/workbench/claude-login': 'POST',
  '/api/workbench/antigravity-login': 'POST',
  '/api/workbench/bridge-run': 'POST',
} as const;

export type WorkbenchCompanionFrame =
  | { type: 'response'; status: number; contentType: string | null }
  | { type: 'chunk'; data: Uint8Array }
  | { type: 'done' | 'error' };
