import assert from "node:assert/strict";
import test from "node:test";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";

import { createMcpServer } from "../src/mcp/server.js";
import { createWorkflowStore } from "../src/state/store.js";
import { toWorkflowEvent } from "../src/ingest/schemas.js";

test("MCP resources expose sessions and a single session snapshot", async () => {
  const store = createWorkflowStore();
  store.applyEvent(
    toWorkflowEvent("session_started", "res-1", { agent: "codex", goal: "Resources" })
  );

  const server = createMcpServer({ store });
  const client = new Client({ name: "test-client", version: "0.1.0" });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await Promise.all([
    server.connect(serverTransport),
    client.connect(clientTransport)
  ]);

  try {
    const list = await client.listResources();
    const uris = list.resources.map((resource) => resource.uri);
    assert.equal(uris.includes("flow://sessions"), true);

    const sessions = await client.readResource({ uri: "flow://sessions" });
    const sessionsBody = JSON.parse(sessions.contents[0].text as string);
    assert.equal(sessionsBody.sessions[0].id, "res-1");

    const one = await client.readResource({ uri: "flow://sessions/res-1" });
    const oneBody = JSON.parse(one.contents[0].text as string);
    assert.equal(oneBody.goal, "Resources");

    const events = await client.readResource({
      uri: "flow://sessions/res-1/events"
    });
    const eventsBody = JSON.parse(events.contents[0].text as string);
    assert.equal(Array.isArray(eventsBody.events), true);
    assert.equal(eventsBody.events.length >= 1, true);
  } finally {
    await client.close();
    await server.close();
  }
});
