import assert from "node:assert/strict";
import test from "node:test";

import { loadConfig } from "../src/config.js";
import { createWorkflowStore } from "../src/state/store.js";
import { createHttpServer } from "../src/web/server.js";

test("HTTP ingest updates session snapshots", async () => {
  const store = createWorkflowStore();
  const app = createHttpServer({
    config: loadConfig({
      AGENT_FLOW_HOST: "127.0.0.1",
      AGENT_FLOW_PORT: "0",
      AGENT_FLOW_DATA_DIR: "/tmp/agent-flow-http-api-test"
    }),
    store
  });

  await app.listen();
  try {
    const address = app.server.address();
    assert.ok(typeof address === "object" && address !== null && "port" in address);
    const baseUrl = `http://127.0.0.1:${address.port}`;

    const ingestResponse = await fetch(`${baseUrl}/api/ingest`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        id: "evt-1",
        sessionId: "session-http",
        type: "session_started",
        timestamp: "2026-05-30T00:00:00.000Z",
        payload: { agent: "codex", goal: "Demo" }
      })
    });
    assert.equal(ingestResponse.status, 202);

    await fetch(`${baseUrl}/api/ingest`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        id: "evt-2",
        sessionId: "session-http",
        type: "plan_replaced",
        timestamp: "2026-05-30T00:01:00.000Z",
        payload: {
          steps: [
            { id: "one", title: "One", status: "complete" },
            { id: "two", title: "Two", status: "in_progress" }
          ]
        }
      })
    });

    const response = await fetch(`${baseUrl}/api/sessions/session-http`);
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.session.id, "session-http");
    assert.equal(body.session.activeNodeId, "two");
    assert.equal(body.session.nodes.length, 2);
  } finally {
    await app.close();
  }
});
