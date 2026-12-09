export interface WorkbenchProjectSummary {
  id: string;
  title: string;
  entry_file: string;
  updated_at: string;
  owner_id?: string;
  workspace_id?: string | null;
  trashed_at?: string | null;
}

export type WorkbenchProjectMutation =
  | { operation: 'rename'; title: string }
  | { operation: 'duplicate'; title?: string }
  | { operation: 'trash' | 'restore' | 'delete' };

export type WorkbenchProjectMutationResponse = WorkbenchProjectSummary | { id: string; deleted: true };
