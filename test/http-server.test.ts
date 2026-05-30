import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import test from "node:test";

import { loadConfig } from "../src/config.js";
import { createHttpServer } from "../src/web/server.js";

test("HTTP server serves localhost health JSON", async () => {
  const config = loadConfig({
    AGENT_FLOW_HOST: "127.0.0.1",
    AGENT_FLOW_PORT: "0",
    AGENT_FLOW_DATA_DIR: "/tmp/agent-flow-http-test"
  });
  const app = createHttpServer({ config });

  await app.listen();
  try {
    const address = app.server.address();
    assert.ok(isAddressInfo(address));

    const response = await fetch(`http://127.0.0.1:${address.port}/healthz`);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("content-type")?.includes("application/json"), true);

    const body = await response.json();
    assert.deepEqual(body, {
      ok: true,
      host: "127.0.0.1",
      port: address.port
    });
  } finally {
    await app.close();
  }
});

function isAddressInfo(value: unknown): value is AddressInfo {
  return typeof value === "object" && value !== null && "port" in value;
}
