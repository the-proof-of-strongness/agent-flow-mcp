import { toWorkflowEvent } from "./schemas.js";
import type { WorkflowEvent, WorkflowEventType } from "../state/types.js";

// Maps Claude Code hook payloads to normalized workflow events. Claude hooks
// carry a `hook_event_name` plus loosely-typed context. Unknown events are still
// recorded (defensively) so nothing is silently dropped; raw payloads are
// preserved for debugging.

const CLAUDE_EVENT_MAP: Record<string, WorkflowEventType> = {
  SessionStart: "session_started",
  UserPromptSubmit: "goal_updated",
  PreToolUse: "tool_started",
  PostToolUse: "tool_completed",
  PostToolUseFailure: "tool_completed",
  SubagentStart: "tool_started",
  SubagentStop: "tool_completed",
  TaskCreated: "node_started",
  TaskCompleted: "node_completed",
  Stop: "summary_added",
  StopFailure: "session_failed"
};

export function mapClaudeHook(body: unknown): WorkflowEvent[] {
  const record = asRecord(body);
  const sessionId = firstString(
    record.session_id,
    record.sessionId,
    record.id
  ) ?? "claude-unknown";

  const hookName = firstString(record.hook_event_name, record.hookEventName);
  const mapped = hookName ? CLAUDE_EVENT_MAP[hookName] : undefined;
  const type: WorkflowEventType = mapped ?? "goal_updated";

  const payload: Record<string, unknown> = {};
  assign(payload, "agent", "claude-code");
  assign(payload, "cwd", firstString(record.cwd));
  assign(payload, "goal", firstString(record.prompt, record.user_prompt));
  assign(payload, "toolName", firstString(record.tool_name, record.toolName));
  // Task lifecycle events become flow nodes — carry a node id + title.
  assign(
    payload,
    "nodeId",
    firstString(record.task_id, record.taskId, record.subagent_id, record.id)
  );
  if (type === "node_started" || type === "node_completed") {
    assign(
      payload,
      "title",
      firstString(record.description, record.title, record.task, record.tool_name)
    );
  }
  assign(
    payload,
    "phase",
    hookName === "PostToolUseFailure" ? "failed" : derivePhase(type)
  );
  assign(payload, "title", firstString(record.title, record.tool_name));
  assign(payload, "summary", firstString(record.summary, record.message));
  assign(
    payload,
    "status",
    type === "session_failed" ? "failed" : undefined
  );

  return [toWorkflowEvent(type, sessionId, payload, { raw: body })];
}

function derivePhase(type: WorkflowEventType): string | undefined {
  if (type === "tool_started") {
    return "started";
  }
  if (type === "tool_completed") {
    return "completed";
  }
  return undefined;
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object"
    ? (value as Record<string, unknown>)
    : {};
}

function firstString(...values: unknown[]): string | undefined {
  for (const value of values) {
    if (typeof value === "string" && value.length > 0) {
      return value;
    }
  }
  return undefined;
}

function assign(
  target: Record<string, unknown>,
  key: string,
  value: unknown
): void {
  if (value !== undefined) {
    target[key] = value;
  }
}
