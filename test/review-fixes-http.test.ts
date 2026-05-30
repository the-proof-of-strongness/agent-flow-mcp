import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import test from "node:test";

import { loadConfig } from "../src/config.js";
import { createWorkflowStore } from "../src/state/store.js";
import { createHttpServer, type AgentFlowHttpServer } from "../src/web/server.js";

function env(extra: Record<string, string> = {}): Record<string, string> {
  return {
    AGENT_FLOW_HOST: "127.0.0.1",
    AGENT_FLOW_PORT: "0",
    AGENT_FLOW_DATA_DIR: "/tmp/agent-flow-fix-test",
    ...extra
  };
}

function urlFor(app: AgentFlowHttpServer): string {
  const address = app.server.address() as AddressInfo;
  return `http://127.0.0.1:${address.port}`;
}

test("doc route rejects percent-encoded path traversal with 400", async () => {
  const app = createHttpServer({ config: loadConfig(env()), store: createWorkflowStore() });
  await app.listen();
  try {
    const res = await fetch(`${urlFor(app)}/api/sessions/..%2Fetc/docs/x`);
    assert.equal(res.status, 400);
  } finally {
    await app.close();
  }
});

test("GET read endpoints require the token when configured", async () => {
  const store = createWorkflowStore();
  const app = createHttpServer({ config: loadConfig(env({ AGENT_FLOW_TOKEN: "t0p" })), store });
  await app.listen();
  try {
    const base = urlFor(app);
    assert.equal((await fetch(`${base}/api/sessions`)).status, 401);
    const ok = await fetch(`${base}/api/sessions`, {
      headers: { authorization: "Bearer t0p" }
    });
    assert.equal(ok.status, 200);
  } finally {
    await app.close();
  }
});

test("request body over the limit is rejected", async () => {
  const app = createHttpServer({ config: loadConfig(env()), store: createWorkflowStore() });
  await app.listen();
  try {
    const huge = "x".repeat(1_200_000);
    // Oversized bodies are rejected: the server stops buffering and tears down
    // the upload, so the client sees either a 4xx or a connection reset. Either
    // outcome proves the body was not accepted/processed.
    let rejected = false;
    try {
      const res = await fetch(`${urlFor(app)}/api/ingest`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ sessionId: "s", type: "session_started", payload: { huge } })
      });
      rejected = res.status >= 400;
    } catch {
      rejected = true;
    }
    assert.equal(rejected, true);
  } finally {
    await app.close();
  }
});

test("raw payload is stripped by default and kept when AGENT_FLOW_STORE_RAW=1", async () => {
  const offStore = createWorkflowStore();
  const off = createHttpServer({ config: loadConfig(env()), store: offStore });
  await off.listen();
  try {
    await fetch(`${urlFor(off)}/api/ingest/claude`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ hook_event_name: "SessionStart", session_id: "raw-off" })
    });
    const ev = offStore.getSession("raw-off")?.events[0];
    assert.equal(ev?.raw, undefined);
  } finally {
    await off.close();
  }

  const onStore = createWorkflowStore();
  const on = createHttpServer({
    config: loadConfig(env({ AGENT_FLOW_STORE_RAW: "1" })),
    store: onStore
  });
  await on.listen();
  try {
    await fetch(`${urlFor(on)}/api/ingest/claude`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ hook_event_name: "SessionStart", session_id: "raw-on" })
    });
    const ev = onStore.getSession("raw-on")?.events[0];
    assert.notEqual(ev?.raw, undefined);
  } finally {
    await on.close();
  }
});

test("OPTIONS preflight from a disallowed origin is rejected", async () => {
  const app = createHttpServer({ config: loadConfig(env()), store: createWorkflowStore() });
  await app.listen();
  try {
    const res = await fetch(`${urlFor(app)}/api/ingest`, {
      method: "OPTIONS",
      headers: { origin: "https://evil.example.com" }
    });
    assert.equal(res.status, 403);
  } finally {
    await app.close();
  }
});

test("GET / sends a Content-Security-Policy header", async () => {
  const app = createHttpServer({ config: loadConfig(env()), store: createWorkflowStore() });
  await app.listen();
  try {
    const res = await fetch(`${urlFor(app)}/`);
    assert.equal(res.headers.get("content-security-policy")?.includes("default-src 'self'"), true);
  } finally {
    await app.close();
  }
});
