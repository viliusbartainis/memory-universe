export const MEMORY_KINDS = [
  "note", "fact", "preference", "instruction", "decision", "goal", "task",
  "idea", "project", "achievement", "skill", "habit",
] as const;
export type MemoryKind = (typeof MEMORY_KINDS)[number];

export const MEMORY_STATUSES = ["confirmed", "assumption", "outdated", "archived"] as const;
export type MemoryStatus = (typeof MEMORY_STATUSES)[number];

export const TASK_STATUSES = ["open", "in_progress", "done"] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

export const LINK_KINDS = ["related", "contradicts", "supersedes", "duplicate", "part_of"] as const;
export type LinkKind = (typeof LINK_KINDS)[number];

export type ChangedBy = "user" | "ai" | "api" | "mcp" | "import";

export interface Category {
  id: string;
  name: string;
  slug: string;
  color: string;
  description: string | null;
  sort: number;
  count?: number;
}

export interface Memory {
  id: string;
  title: string;
  content: string;
  category_id: string | null;
  project_id: string | null;
  kind: MemoryKind;
  status: MemoryStatus;
  importance: number;
  tags: string[];
  source: string;
  task_status: TaskStatus | null;
  due_at: string | null;
  version: number;
  created_at: string;
  updated_at: string;
}

export interface MemoryLink {
  id: string;
  source_id: string;
  target_id: string;
  kind: LinkKind;
  strength: number;
  auto: boolean;
}

export interface GraphNode {
  id: string;
  title: string;
  category_id: string | null;
  project_id: string | null;
  kind: MemoryKind;
  status: MemoryStatus;
  importance: number;
  tags: string[];
  task_status: TaskStatus | null;
  updated_at: string;
  created_at: string;
}

export interface GraphData {
  nodes: GraphNode[];
  links: { source: string; target: string; kind: LinkKind; strength: number }[];
}

export interface Suggestion {
  id: string;
  type: "new" | "update" | "contradiction" | "duplicate" | "outdated";
  title: string;
  detail: string | null;
  payload: Record<string, unknown>;
  memory_ids: string[];
  import_id: string | null;
  status: "pending" | "accepted" | "dismissed";
  created_at: string;
}

export interface UserSettings {
  graphMode?: "3d" | "2d";
  quality?: "auto" | "high" | "medium" | "low";
  animations?: boolean;
  lightweight?: boolean;
  showLabels?: boolean;
}
