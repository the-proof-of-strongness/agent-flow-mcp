import assert from "node:assert/strict";
import test from "node:test";

import { parseNormalizedEvent } from "../src/ingest/schemas.js";
import { mapClaudeHook } from "../src/ingest/claude-adapter.js";
import { mapCodexHook } from "../src/ingest/codex-adapter.js";

test("normalized event schema accepts valid and rejects invalid input", () => {
  const event = parseNormalizedEvent({
    sessionId: "s1",
    type: "node_updated",
    payload: { nodeId: "a", status: "complete" }
  });
  assert.equal(event.sessionId, "s1");
  assert.equal(event.type, "node_updated");
  assert.ok(event.id.length > 0);

  assert.throws(() => parseNormalizedEvent({ type: "node_updated" }));
  assert.throws(() => parseNormalizedEvent({ sessionId: "s1", type: "nope" }));
});

test("claude adapter maps known lifecycle events", () => {
  const [start] = mapClaudeHook({
    hook_event_name: "SessionStart",
    session_id: "claude-1",
    cwd: "/work"
  });
  assert.equal(start.type, "session_started");
  assert.equal(start.sessionId, "claude-1");
  assert.equal(start.payload.cwd, "/work");

  const [pre] = mapClaudeHook({
    hook_event_name: "PreToolUse",
    session_id: "claude-1",
    tool_name: "Bash"
  });
  assert.equal(pre.type, "tool_started");
  assert.equal(pre.payload.toolName, "Bash");
  assert.equal(pre.payload.phase, "started");
});

test("claude adapter handles missing fields safely", () => {
  const events = mapClaudeHook({});
  assert.equal(events.length, 1);
  assert.equal(events[0].sessionId, "claude-unknown");
  assert.equal(events[0].type, "goal_updated");
});

test("codex adapter maps tool lifecycle and preserves raw", () => {
  const raw = {
    session_id: "codex-1",
    event: "tool_start",
    tool_name: "shell",
    command: "ls -la",
    cwd: "/repo"
  };
  const [event] = mapCodexHook(raw);
  assert.equal(event.type, "tool_started");
  assert.equal(event.sessionId, "codex-1");
  assert.equal(event.payload.toolName, "shell");
  assert.equal(event.payload.phase, "started");
  assert.deepEqual(event.raw, raw);
});

test("codex adapter is defensive against unknown payloads", () => {
  const [event] = mapCodexHook("not-an-object");
  assert.equal(event.sessionId, "codex-unknown");
  assert.equal(event.type, "goal_updated");
});
