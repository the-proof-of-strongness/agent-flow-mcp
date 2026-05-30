import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import test from "node:test";

import { loadConfig } from "../src/config.js";
import { createWorkflowStore } from "../src/state/store.js";
import { createHttpServer } from "../src/web/server.js";
import {
  claudeHookSnippet,
  codexConfigSnippet,
  installSnippets
} from "../src/cli/install-snippets.js";
import { parseRelayArgs, relay } from "../src/cli/hook-relay.js";

const SNIPPET_CONFIG = { host: "127.0.0.1", port: 4173, command: "agent-flow-mcp" };

test("install snippets include codex and claude config", () => {
  const codex = codexConfigSnippet(SNIPPET_CONFIG);
  assert.equal(codex.includes("[mcp_servers.agent-flow]"), true);
  assert.equal(codex.includes('command = "agent-flow-mcp"'), true);

  const claude = claudeHookSnippet(SNIPPET_CONFIG);
  assert.equal(claude.includes("/api/ingest/claude"), true);
  assert.equal(claude.includes("SessionStart"), true);

  const all = installSnippets(SNIPPET_CONFIG);
  assert.equal(all.includes("Codex MCP config"), true);
  assert.equal(all.includes("Claude Code hooks"), true);
});

test("relay arg parsing reads target and token", () => {
  assert.deepEqual(parseRelayArgs(["--target", "http://x/y"]), {
    target: "http://x/y"
  });
  assert.deepEqual(parseRelayArgs(["--target=http://x/y", "--token=abc"]), {
    target: "http://x/y",
    token: "abc"
  });
  assert.equal(parseRelayArgs([]).target, "http://127.0.0.1:4173/api/ingest/claude");
});

test("relay posts a hook payload to the ingest endpoint", async () => {
  const store = createWorkflowStore();
  const app = createHttpServer({
    config: loadConfig({
      AGENT_FLOW_HOST: "127.0.0.1",
      AGENT_FLOW_PORT: "0",
      AGENT_FLOW_DATA_DIR: "/tmp/agent-flow-relay-test"
    }),
    store
  });
  await app.listen();
  try {
    const address = app.server.address() as AddressInfo;
    const target = `http://127.0.0.1:${address.port}/api/ingest/claude`;
    const status = await relay(
      { target },
      JSON.stringify({ hook_event_name: "SessionStart", session_id: "relay-1" })
    );
    assert.equal(status, 202);
    assert.equal(store.getSession("relay-1")?.status, "running");
  } finally {
    await app.close();
  }
});
