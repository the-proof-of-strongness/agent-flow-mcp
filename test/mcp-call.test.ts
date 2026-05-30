import assert from "node:assert/strict";
import test from "node:test";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";

import { createMcpServer } from "../src/mcp/server.js";
import { createWorkflowStore } from "../src/state/store.js";

test("MCP flow tools mutate the shared workflow store", async () => {
  const store = createWorkflowStore();
  const server = createMcpServer({ store });
  const client = new Client({ name: "test-client", version: "0.1.0" });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();

  await Promise.all([
    server.connect(serverTransport),
    client.connect(clientTransport)
  ]);

  try {
    await client.callTool({
      name: "flow_start_session",
      arguments: {
        sessionId: "session-mcp",
        agent: "codex",
        goal: "MCP demo"
      }
    });
    await client.callTool({
      name: "flow_set_plan",
      arguments: {
        sessionId: "session-mcp",
        steps: [{ id: "build", title: "Build", status: "pending" }]
      }
    });
    await client.callTool({
      name: "flow_record_test",
      arguments: {
        sessionId: "session-mcp",
        nodeId: "build",
        id: "unit",
        name: "unit",
        status: "pass"
      }
    });

    const session = store.getSession("session-mcp");
    assert.equal(session?.goal, "MCP demo");
    assert.equal(session?.nodes[0].tests?.[0].status, "pass");
  } finally {
    await client.close();
    await server.close();
  }
});
