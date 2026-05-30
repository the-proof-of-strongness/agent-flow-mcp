import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import test from "node:test";

import { loadConfig } from "../src/config.js";
import { createWorkflowStore } from "../src/state/store.js";
import { createHttpServer, type AgentFlowHttpServer } from "../src/web/server.js";
import { toWorkflowEvent } from "../src/ingest/schemas.js";

function baseEnv(extra: Record<string, string> = {}): Record<string, string> {
  return {
    AGENT_FLOW_HOST: "127.0.0.1",
    AGENT_FLOW_PORT: "0",
    AGENT_FLOW_DATA_DIR: "/tmp/agent-flow-web-test",
    ...extra
  };
}

function urlFor(app: AgentFlowHttpServer): string {
  const address = app.server.address() as AddressInfo;
  return `http://127.0.0.1:${address.port}`;
}

test("GET / serves the flow board HTML", async () => {
  const app = createHttpServer({ config: loadConfig(baseEnv()), store: createWorkflowStore() });
  await app.listen();
  try {
    const response = await fetch(`${urlFor(app)}/`);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("content-type")?.includes("text/html"), true);
    const html = await response.text();
    assert.equal(html.includes("Agent Flow"), true);
    assert.equal(html.includes("/api/events"), true);
  } finally {
    await app.close();
  }
});

test("claude ingest endpoint maps a hook payload into a session", async () => {
  const store = createWorkflowStore();
  const app = createHttpServer({ config: loadConfig(baseEnv()), store });
  await app.listen();
  try {
    const response = await fetch(`${urlFor(app)}/api/ingest/claude`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        hook_event_name: "SessionStart",
        session_id: "claude-web",
        cwd: "/repo"
      })
    });
    assert.equal(response.status, 202);
    assert.equal(store.getSession("claude-web")?.status, "running");
  } finally {
    await app.close();
  }
});

test("SSE replays a snapshot then streams workflow events", async () => {
  const store = createWorkflowStore();
  const app = createHttpServer({ config: loadConfig(baseEnv()), store });
  await app.listen();

  const controller = new AbortController();
  try {
    const response = await fetch(`${urlFor(app)}/api/events`, {
      headers: { accept: "text/event-stream" },
      signal: controller.signal
    });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("content-type")?.includes("text/event-stream"), true);

    const reader = response.body!.getReader();
    const decoder = new TextDecoder();

    async function readUntil(marker: string): Promise<string> {
      let buffer = "";
      while (!buffer.includes(marker)) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
      }
      return buffer;
    }

    const snapshot = await readUntil("event: snapshot");
    assert.equal(snapshot.includes("event: snapshot"), true);

    store.applyEvent(
      toWorkflowEvent("session_started", "sse-1", { agent: "codex", goal: "Stream" })
    );

    const update = await readUntil("workflow_event");
    assert.equal(update.includes("workflow_event"), true);
    assert.equal(update.includes("sse-1"), true);
  } finally {
    controller.abort();
    await app.close();
  }
});

test("non-allowed Origin is rejected", async () => {
  const app = createHttpServer({ config: loadConfig(baseEnv()), store: createWorkflowStore() });
  await app.listen();
  try {
    const response = await fetch(`${urlFor(app)}/api/sessions`, {
      headers: { origin: "https://evil.example.com" }
    });
    assert.equal(response.status, 403);
  } finally {
    await app.close();
  }
});

test("token-protected ingest rejects missing token and accepts the bearer", async () => {
  const store = createWorkflowStore();
  const app = createHttpServer({
    config: loadConfig(baseEnv({ AGENT_FLOW_TOKEN: "secret-token" })),
    store
  });
  await app.listen();
  try {
    const unauthorized = await fetch(`${urlFor(app)}/api/ingest/claude`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ hook_event_name: "SessionStart", session_id: "t1" })
    });
    assert.equal(unauthorized.status, 401);

    const authorized = await fetch(`${urlFor(app)}/api/ingest/claude`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: "Bearer secret-token"
      },
      body: JSON.stringify({ hook_event_name: "SessionStart", session_id: "t1" })
    });
    assert.equal(authorized.status, 202);
    assert.equal(store.getSession("t1")?.status, "running");
  } finally {
    await app.close();
  }
});

test("doc endpoint serves inline document content", async () => {
  const store = createWorkflowStore();
  const app = createHttpServer({ config: loadConfig(baseEnv()), store });
  await app.listen();
  try {
    store.applyEvent(
      toWorkflowEvent("plan_replaced", "doc-s", {
        steps: [{ id: "n1", title: "Node" }]
      })
    );
    store.applyEvent(
      toWorkflowEvent("doc_recorded", "doc-s", {
        nodeId: "n1",
        id: "d1",
        title: "Notes",
        content: "# Notes\nhello"
      })
    );

    const response = await fetch(`${urlFor(app)}/api/sessions/doc-s/docs/d1`);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("content-type")?.includes("text/markdown"), true);
    assert.equal(await response.text(), "# Notes\nhello");

    const missing = await fetch(`${urlFor(app)}/api/sessions/doc-s/docs/nope`);
    assert.equal(missing.status, 404);
  } finally {
    await app.close();
  }
});
