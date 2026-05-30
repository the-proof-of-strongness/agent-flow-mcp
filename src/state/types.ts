export type WorkflowStatus =
  | "pending"
  | "in_progress"
  | "blocked"
  | "failed"
  | "complete"
  | "skipped";

export type SessionStatus = "idle" | "running" | "blocked" | "failed" | "complete";

export type WorkflowTestStatus =
  | "not_run"
  | "running"
  | "pass"
  | "fail"
  | "blocked"
  | "skipped";

export type WorkflowEventType =
  | "session_started"
  | "goal_updated"
  | "plan_replaced"
  | "node_started"
  | "node_updated"
  | "node_completed"
  | "node_blocked"
  | "tool_started"
  | "tool_completed"
  | "summary_added"
  | "verification_added"
  | "question_recorded"
  | "test_recorded"
  | "doc_recorded"
  | "session_completed"
  | "session_failed"
  | "session_blocked";

export type WorkflowEvent = {
  id: string;
  sessionId: string;
  type: WorkflowEventType;
  timestamp: string;
  payload: Record<string, unknown>;
  raw?: unknown;
};

export type WorkflowSession = {
  id: string;
  agent: "codex" | "claude-code" | "unknown";
  cwd?: string;
  goal?: string;
  createdAt: string;
  updatedAt: string;
  status: SessionStatus;
  activeNodeId?: string;
  nodes: WorkflowNode[];
  edges: WorkflowEdge[];
  events: WorkflowEvent[];
};

export type WorkflowNode = {
  id: string;
  title: string;
  kind: "goal" | "plan" | "task" | "tool" | "verification" | "summary";
  status: WorkflowStatus;
  summary?: string;
  details?: string;
  startedAt?: string;
  completedAt?: string;
  updatedAt: string;
  order: number;
  source: {
    type: "mcp-tool" | "hook" | "http-ingest" | "derived";
    eventName?: string;
    toolName?: string;
  };
  questions?: WorkflowQuestion[];
  tests?: WorkflowTest[];
  docs?: WorkflowDocRef[];
};

export type WorkflowQuestion = {
  id: string;
  text: string;
  status: "open" | "answered" | "dismissed";
  answer?: string;
  answeredAt?: string;
  updatedAt: string;
};

export type WorkflowTest = {
  id: string;
  name: string;
  status: WorkflowTestStatus;
  message?: string;
  lastRunAt?: string;
  updatedAt: string;
};

export type WorkflowDocRef = {
  id: string;
  title: string;
  path?: string;
  content?: string;
  updatedAt: string;
};

export type WorkflowEdge = {
  id: string;
  from: string;
  to: string;
  label?: string;
  kind: "sequence" | "dependency" | "branch" | "retry";
};

export type WorkflowState = {
  sessions: Record<string, WorkflowSession>;
};
