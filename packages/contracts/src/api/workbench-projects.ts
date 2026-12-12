export interface WorkbenchProjectSummary {
  id: string;
  title: string;
  entry_file: string;
  updated_at: string;
  owner_id?: string;
  workspace_id?: string | null;
  trashed_at?: string | null;
  /** Authoritative server-side edit access. When omitted, the client derives it from owner_id/workspace role. */
  can_manage?: boolean;
}

export type WorkbenchProjectMutation =
  | { operation: 'rename'; title: string }
  | { operation: 'duplicate'; title?: string }
  | { operation: 'trash' | 'restore' | 'delete' };

export type WorkbenchProjectMutationResponse = WorkbenchProjectSummary | { id: string; deleted: true };
