import { z } from "zod";

export type FlowToolDefinition = {
  name: string;
  title: string;
  description: string;
  inputSchema: z.ZodRawShape;
};

const sessionId = z.string().min(1);
const nodeId = z.string().min(1);
const workflowStatus = z.enum([
  "pending",
  "in_progress",
  "blocked",
  "failed",
  "complete",
  "skipped"
]);

export function listFlowTools(): FlowToolDefinition[] {
  return [
    {
      name: "flow_start_session",
      title: "Start Flow Session",
      description: "Starts or resumes a visible workflow session.",
      inputSchema: {
        sessionId: sessionId.optional(),
        agent: z.enum(["codex", "claude-code", "unknown"]).optional(),
        cwd: z.string().optional(),
        goal: z.string().optional()
      }
    },
    {
      name: "flow_set_plan",
      title: "Set Flow Plan",
      description: "Replaces the visible plan for a session.",
      inputSchema: {
        sessionId,
        goal: z.string().optional(),
        steps: z.array(
          z.object({
            id: z.string().optional(),
            title: z.string().min(1),
            summary: z.string().optional(),
            status: workflowStatus.optional(),
            dependsOn: z.array(z.string()).optional()
          })
        )
      }
    },
    {
      name: "flow_update_node",
      title: "Update Flow Node",
      description: "Updates one workflow node.",
      inputSchema: {
        sessionId,
        nodeId,
        status: workflowStatus.optional(),
        summary: z.string().optional(),
        details: z.string().optional()
      }
    },
    {
      name: "flow_add_summary",
      title: "Add Flow Summary",
      description: "Adds a concise summary to a session or node.",
      inputSchema: {
        sessionId,
        nodeId: nodeId.optional(),
        summary: z.string().min(1)
      }
    },
    {
      name: "flow_record_tool_event",
      title: "Record Tool Event",
      description: "Records a tool lifecycle event.",
      inputSchema: {
        sessionId,
        toolName: z.string().min(1),
        phase: z.enum(["started", "completed", "failed"]),
        title: z.string().optional(),
        summary: z.string().optional(),
        metadata: z.record(z.string(), z.unknown()).optional()
      }
    },
    {
      name: "flow_record_question",
      title: "Record Question",
      description: "Records an informational question on a node.",
      inputSchema: {
        sessionId,
        nodeId,
        id: z.string().optional(),
        text: z.string().min(1),
        status: z.enum(["open", "answered", "dismissed"]).optional(),
        answer: z.string().optional(),
        answeredAt: z.string().optional()
      }
    },
    {
      name: "flow_record_test",
      title: "Record Test",
      description: "Records test telemetry on a node.",
      inputSchema: {
        sessionId,
        nodeId,
        id: z.string().optional(),
        name: z.string().min(1),
        status: z.enum([
          "not_run",
          "running",
          "pass",
          "fail",
          "blocked",
          "skipped"
        ]),
        message: z.string().optional(),
        lastRunAt: z.string().optional()
      }
    },
    {
      name: "flow_record_doc",
      title: "Record Document",
      description: "Records a read-only document reference on a node.",
      inputSchema: {
        sessionId,
        nodeId,
        id: z.string().optional(),
        title: z.string().min(1),
        path: z.string().optional(),
        content: z.string().optional()
      }
    },
    {
      name: "flow_complete_session",
      title: "Complete Flow Session",
      description: "Marks a workflow session complete, failed, or blocked.",
      inputSchema: {
        sessionId,
        status: z.enum(["complete", "failed", "blocked"]),
        summary: z.string().optional()
      }
    }
  ];
}
