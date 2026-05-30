import { z } from "zod";

import type { WorkflowEvent, WorkflowEventType } from "../state/types.js";

// Validates a normalized workflow event posted to POST /api/ingest. Adapters
// (codex/claude) produce already-normalized events; this schema guards the
// direct ingest path used by scripts and explicit tool relays.

const workflowEventType = z.enum([
  "session_started",
  "goal_updated",
  "plan_replaced",
  "node_started",
  "node_updated",
  "node_completed",
  "node_blocked",
  "tool_started",
  "tool_completed",
  "summary_added",
  "verification_added",
  "question_recorded",
  "test_recorded",
  "doc_recorded",
  "session_completed",
  "session_failed",
  "session_blocked"
]);

export const normalizedEventSchema = z.object({
  id: z.string().min(1).optional(),
  sessionId: z.string().min(1),
  type: workflowEventType,
  timestamp: z.string().min(1).optional(),
  payload: z.record(z.string(), z.unknown()).optional(),
  raw: z.unknown().optional()
});

export type NormalizedEventInput = z.infer<typeof normalizedEventSchema>;

export function parseNormalizedEvent(body: unknown): WorkflowEvent {
  const input = normalizedEventSchema.parse(body);
  return toWorkflowEvent(input.type, input.sessionId, input.payload ?? {}, {
    id: input.id,
    timestamp: input.timestamp,
    raw: input.raw
  });
}

export function toWorkflowEvent(
  type: WorkflowEventType,
  sessionId: string,
  payload: Record<string, unknown>,
  options: { id?: string; timestamp?: string; raw?: unknown } = {}
): WorkflowEvent {
  return {
    id: options.id ?? crypto.randomUUID(),
    sessionId,
    type,
    timestamp: options.timestamp ?? new Date().toISOString(),
    payload,
    ...(options.raw === undefined ? {} : { raw: options.raw })
  };
}
