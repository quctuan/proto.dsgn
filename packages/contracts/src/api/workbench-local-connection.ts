export const WORKBENCH_LOCAL_CONNECT_PATH = '/api/workbench/bridge-connect';
export const WORKBENCH_LOCAL_PROTOCOL = 'proto-local-v1';

export const WORKBENCH_SUBSCRIPTION_PROVIDERS = ['codex', 'claude', 'antigravity'] as const;
export type WorkbenchSubscriptionProvider = typeof WORKBENCH_SUBSCRIPTION_PROVIDERS[number];
export type WorkbenchSubscriptionAction = 'status' | 'install' | 'start' | 'cancel';

export interface WorkbenchSubscriptionReply {
  state?: 'missing' | 'signed-out' | 'connected' | 'signing-in';
  email?: string;
  plan?: string;
  url?: string;
  command?: string;
  error?: string;
}

export const WORKBENCH_LOCAL_CONNECTION_REQUESTS = {
  '/api/workbench/bridge-agents': 'GET',
  '/api/workbench/codex-login': 'POST',
  '/api/workbench/claude-login': 'POST',
  '/api/workbench/antigravity-login': 'POST',
  '/api/workbench/bridge-run': 'POST',
} as const;

export type WorkbenchLocalConnectionPath = keyof typeof WORKBENCH_LOCAL_CONNECTION_REQUESTS;

export type WorkbenchLocalResponseFrame =
  | { type: 'response'; status: number }
  | { type: 'chunk'; bytes: Uint8Array }
  | { type: 'end' }
  | { type: 'error' };
