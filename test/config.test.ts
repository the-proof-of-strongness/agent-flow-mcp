import assert from "node:assert/strict";
import test from "node:test";

import { loadConfig } from "../src/config.js";

test("loadConfig defaults to localhost-only HTTP settings", () => {
  const config = loadConfig({});

  assert.equal(config.host, "127.0.0.1");
  assert.equal(config.port, 4173);
  assert.equal(config.allowOrigins.includes("http://127.0.0.1:4173"), true);
  assert.match(config.dataDir, /\.agent-flow-mcp$/);
});

test("loadConfig accepts explicit environment overrides", () => {
  const config = loadConfig({
    AGENT_FLOW_HOST: "127.0.0.1",
    AGENT_FLOW_PORT: "5188",
    AGENT_FLOW_DATA_DIR: "/tmp/agent-flow-test",
    AGENT_FLOW_ALLOW_ORIGINS: "http://127.0.0.1:5188,http://localhost:5188",
    AGENT_FLOW_TOKEN: "test-token"
  });

  assert.equal(config.port, 5188);
  assert.equal(config.dataDir, "/tmp/agent-flow-test");
  assert.deepEqual(config.allowOrigins, [
    "http://127.0.0.1:5188",
    "http://localhost:5188"
  ]);
  assert.equal(config.token, "test-token");
});
