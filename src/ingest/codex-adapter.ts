import { toWorkflowEvent } from "./schemas.js";
import type { WorkflowEvent, WorkflowEventType } from "../state/types.js";

// Defensive Codex adapter (spec "Hook Adapter Requirements"). Codex hook schemas
// vary by version, so we:
//   - accept generic JSON,
//   - preserve the raw payload,
//   - map only stable fields that are present,
//   - never throw on missing fields.

export function mapCodexHook(body: unknown): WorkflowEvent[] {
  const record = asRecord(body);
  const sessionId = firstString(
    record.session_id,
    record.sessionId,
    record.id,
    record.conversation_id
  ) ?? "codex-unknown";

  const toolName = firstString(
    record.tool_name,
    record.toolName,
    record.command,
    record.cmd
  );
  const lifecycle = firstString(
    record.event,
    record.event_type,
    record.lifecycle,
    record.phase
  );

  const type = resolveType(lifecycle, toolName);

  const payload: Record<string, unknown> = {};
  assign(payload, "agent", "codex");
  assign(payload, "cwd", firstString(record.cwd, record.working_directory));
  assign(payload, "goal", firstString(record.goal, record.prompt));
  assign(payload, "toolName", toolName);
  assign(payload, "phase", resolvePhase(lifecycle, type));
  assign(payload, "title", firstString(record.title, toolName));
  assign(
    payload,
    "summary",
    firstString(record.summary, record.message, record.command)
  );

  return [toWorkflowEvent(type, sessionId, payload, { raw: body })];
}

function resolveType(
  lifecycle: string | undefined,
  toolName: string | undefined
): WorkflowEventType {
  const normalized = lifecycle?.toLowerCase() ?? "";
  if (normalized.includes("start") && !toolName) {
    return "session_started";
  }
  if (normalized.includes("complete") || normalized.includes("stop")) {
    return toolName ? "tool_completed" : "session_completed";
  }
  if (normalized.includes("fail") || normalized.includes("error")) {
    return toolName ? "tool_completed" : "session_failed";
  }
  if (toolName) {
    return normalized.includes("end") || normalized.includes("post")
      ? "tool_completed"
      : "tool_started";
  }
  return "goal_updated";
}

function resolvePhase(
  lifecycle: string | undefined,
  type: WorkflowEventType
): string | undefined {
  const normalized = lifecycle?.toLowerCase() ?? "";
  if (normalized.includes("fail") || normalized.includes("error")) {
    return "failed";
  }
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
