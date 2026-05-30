import assert from "node:assert/strict";
import test from "node:test";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";

import { createMcpServer } from "../src/mcp/server.js";
import { createWorkflowStore } from "../src/state/store.js";

async function connect(webBaseUrl?: string) {
  const store = createWorkflowStore();
  const server = createMcpServer(
    webBaseUrl === undefined ? { store } : { store, webBaseUrl }
  );
  const client = new Client({ name: "test", version: "0.1.0" });
  const [c, s] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(s), client.connect(c)]);
  return { store, server, client };
}

test("flow_start_session returns webUrl when a base URL is configured", async () => {
  const { store, server, client } = await connect("http://127.0.0.1:4173");
  try {
    const result = await client.callTool({
      name: "flow_start_session",
      arguments: { sessionId: "w1", agent: "codex", goal: "demo" }
    });
    const structured = result.structuredContent as Record<string, unknown>;
    assert.equal(structured.webUrl, "http://127.0.0.1:4173");
    assert.ok(store.getSession("w1"));
  } finally {
    await client.close();
    await server.close();
  }
});

test("flow_complete_session status=blocked yields a blocked session, not failed", async () => {
  const { store, server, client } = await connect();
  try {
    await client.callTool({
      name: "flow_start_session",
      arguments: { sessionId: "b1", agent: "codex" }
    });
    await client.callTool({
      name: "flow_complete_session",
      arguments: { sessionId: "b1", status: "blocked", summary: "waiting on input" }
    });
    assert.equal(store.getSession("b1")?.status, "blocked");
  } finally {
    await client.close();
    await server.close();
  }
});
