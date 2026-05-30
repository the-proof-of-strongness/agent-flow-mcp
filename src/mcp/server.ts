import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";

import { listFlowTools } from "./tools.js";
import { registerFlowResources } from "./resources.js";
import { defaultWorkflowStore, type WorkflowStore } from "../state/store.js";
import type { WorkflowEvent, WorkflowEventType } from "../state/types.js";

export type McpServerOptions = {
  store?: WorkflowStore;
  // Base URL of the flow board, returned by flow_start_session as `webUrl`.
  webBaseUrl?: string;
};

export function createMcpServer(options: McpServerOptions = {}): McpServer {
  const store = options.store ?? defaultWorkflowStore;
  const webBaseUrl = options.webBaseUrl;
  const server = new McpServer({
    name: "agent-flow-mcp",
    version: "0.1.0"
  });

  for (const tool of listFlowTools()) {
    server.registerTool(
      tool.name,
      {
        title: tool.title,
        description: tool.description,
        inputSchema: tool.inputSchema
      },
      async (args) =>
        handleToolCall(store, webBaseUrl, tool.name, args as Record<string, unknown>)
    );
  }

  registerFlowResources(server, store);

  return server;
}

function handleToolCall(
  store: WorkflowStore,
  webBaseUrl: string | undefined,
  toolName: string,
  args: Record<string, unknown>
) {
  const sessionId = readSessionId(args);
  const event = toolCallToEvent(toolName, sessionId, args);
  const session = store.applyEvent(event);

  const summary: Record<string, unknown> = {
    ok: true,
    sessionId: session.id,
    eventType: event.type
  };
  // Spec: flow_start_session returns { sessionId, webUrl }.
  if (toolName === "flow_start_session" && webBaseUrl) {
    summary.webUrl = webBaseUrl;
  }

  return {
    content: [
      {
        type: "text" as const,
        text: JSON.stringify(summary)
      }
    ],
    structuredContent: {
      ...summary,
      session,
      event
    }
  };
}

function toolCallToEvent(
  toolName: string,
  sessionId: string,
  args: Record<string, unknown>
): WorkflowEvent {
  return {
    id: crypto.randomUUID(),
    sessionId,
    type: toolNameToEventType(toolName, args),
    timestamp: new Date().toISOString(),
    payload: { ...args }
  };
}

function toolNameToEventType(
  toolName: string,
  args: Record<string, unknown>
): WorkflowEventType {
  switch (toolName) {
    case "flow_start_session":
      return "session_started";
    case "flow_set_plan":
      return "plan_replaced";
    case "flow_update_node":
      return "node_updated";
    case "flow_add_summary":
      return "summary_added";
    case "flow_record_tool_event":
      // failed maps to tool_completed but carries phase:"failed" so the reducer
      // marks the tool node failed rather than complete.
      return args.phase === "started" ? "tool_started" : "tool_completed";
    case "flow_record_question":
      return "question_recorded";
    case "flow_record_test":
      return "test_recorded";
    case "flow_record_doc":
      return "doc_recorded";
    case "flow_complete_session":
      if (args.status === "complete") {
        return "session_completed";
      }
      return args.status === "blocked" ? "session_blocked" : "session_failed";
    default:
      return "node_updated";
  }
}

function readSessionId(args: Record<string, unknown>): string {
  if (typeof args.sessionId === "string" && args.sessionId.length > 0) {
    return args.sessionId;
  }
  return crypto.randomUUID();
}
