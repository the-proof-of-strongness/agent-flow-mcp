import {
  McpServer,
  ResourceTemplate
} from "@modelcontextprotocol/sdk/server/mcp.js";

import type { WorkflowStore } from "../state/store.js";

// Registers the read-only Agent Flow resources (spec "Resources"):
//   flow://sessions                       list of known sessions
//   flow://sessions/{sessionId}           normalized snapshot for one session
//   flow://sessions/{sessionId}/events    recent event history for one session
export function registerFlowResources(
  server: McpServer,
  store: WorkflowStore
): void {
  server.registerResource(
    "flow-sessions",
    "flow://sessions",
    {
      title: "Flow Sessions",
      description: "List of known workflow sessions.",
      mimeType: "application/json"
    },
    async (uri) => ({
      contents: [
        {
          uri: uri.href,
          mimeType: "application/json",
          text: JSON.stringify(
            { sessions: store.getSessions() },
            null,
            2
          )
        }
      ]
    })
  );

  server.registerResource(
    "flow-session",
    new ResourceTemplate("flow://sessions/{sessionId}", { list: undefined }),
    {
      title: "Flow Session Snapshot",
      description: "Normalized current state for one session.",
      mimeType: "application/json"
    },
    async (uri, variables) => {
      const sessionId = readVariable(variables.sessionId);
      const session = store.getSession(sessionId);
      return {
        contents: [
          {
            uri: uri.href,
            mimeType: "application/json",
            text: JSON.stringify(session ?? { error: "session_not_found" }, null, 2)
          }
        ]
      };
    }
  );

  server.registerResource(
    "flow-session-events",
    new ResourceTemplate("flow://sessions/{sessionId}/events", {
      list: undefined
    }),
    {
      title: "Flow Session Events",
      description: "Recent event history for one session.",
      mimeType: "application/json"
    },
    async (uri, variables) => {
      const sessionId = readVariable(variables.sessionId);
      const session = store.getSession(sessionId);
      return {
        contents: [
          {
            uri: uri.href,
            mimeType: "application/json",
            text: JSON.stringify({ events: session?.events ?? [] }, null, 2)
          }
        ]
      };
    }
  );
}

function readVariable(value: string | string[] | undefined): string {
  if (Array.isArray(value)) {
    return value[0] ?? "";
  }
  return value ?? "";
}
