import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { applyWorkflowEvent, createEmptyState } from "../src/state/reducer.js";
import { createPersistence, isSafeId } from "../src/state/persistence.js";
import { createWorkflowStore } from "../src/state/store.js";
import { toWorkflowEvent } from "../src/ingest/schemas.js";
import type { WorkflowState } from "../src/state/types.js";

function reduce(state: WorkflowState, type: any, sessionId: string, payload: any): WorkflowState {
  return applyWorkflowEvent(state, toWorkflowEvent(type, sessionId, payload));
}

test("isSafeId blocks traversal and percent-decoded escapes", () => {
  assert.equal(isSafeId("good-id_1.2"), true);
  assert.equal(isSafeId("../etc"), false);
  assert.equal(isSafeId("a/b"), false);
  assert.equal(isSafeId(".."), false);
  assert.equal(isSafeId(""), false);
});

test("persistence rejects unsafe sessionId at write time", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "agent-flow-guard-"));
  const persistence = createPersistence(dir);
  const evil = toWorkflowEvent("session_started", "../escape", {});
  assert.throws(
    () => persistence.persist(evil, { id: "../escape" } as never),
    /Unsafe sessionId/
  );
  assert.throws(() => persistence.writeDoc("../x", "d", "body"), /Unsafe/);
});

test("invalid status enum values are rejected, node stays pending", () => {
  let state = createEmptyState();
  state = reduce(state, "plan_replaced", "s", {
    steps: [{ id: "a", title: "A", status: "bogus" }]
  });
  assert.equal(state.sessions.s.nodes[0].status, "pending");

  state = reduce(state, "node_updated", "s", { nodeId: "a", status: "nope" });
  assert.equal(state.sessions.s.nodes[0].status, "pending");
});

test("node_started creates a node; node_completed completes it; startedAt set", () => {
  let state = createEmptyState();
  state = reduce(state, "node_started", "s", { nodeId: "task1", title: "Task 1" });
  const created = state.sessions.s.nodes[0];
  assert.equal(created.id, "task1");
  assert.equal(created.status, "in_progress");
  assert.ok(created.startedAt);
  assert.equal(state.sessions.s.activeNodeId, "task1");

  state = reduce(state, "node_completed", "s", { nodeId: "task1" });
  assert.equal(state.sessions.s.nodes[0].status, "complete");
  assert.equal(state.sessions.s.activeNodeId, undefined);
});

test("tool events create a tool node; failed phase marks it failed", () => {
  let state = createEmptyState();
  state = reduce(state, "tool_started", "s", { toolName: "Bash", phase: "started" });
  const node = state.sessions.s.nodes[0];
  assert.equal(node.id, "tool:Bash");
  assert.equal(node.kind, "tool");
  assert.equal(node.status, "in_progress");

  state = reduce(state, "tool_completed", "s", { toolName: "Bash", phase: "failed" });
  assert.equal(state.sessions.s.nodes[0].status, "failed");
});

test("activeNodeId is cleared when the active node is blocked", () => {
  let state = createEmptyState();
  state = reduce(state, "plan_replaced", "s", {
    steps: [{ id: "a", title: "A", status: "in_progress" }]
  });
  state = reduce(state, "node_updated", "s", { nodeId: "a", status: "blocked" });
  assert.equal(state.sessions.s.nodes[0].status, "blocked");
  assert.equal(state.sessions.s.activeNodeId, undefined);
});

test("session_blocked sets session status to blocked", () => {
  let state = createEmptyState();
  state = reduce(state, "session_started", "s", {});
  state = reduce(state, "session_blocked", "s", {});
  assert.equal(state.sessions.s.status, "blocked");
});

test("store redacts secrets before they reach memory/subscribers", () => {
  const store = createWorkflowStore();
  let broadcastGoal = "";
  store.subscribe((_event, session) => {
    broadcastGoal = session.goal ?? "";
  });
  const session = store.applyEvent(
    toWorkflowEvent("session_started", "s", {
      goal: "leaked sk-ant-abcdef0123456789 here"
    })
  );
  assert.equal(session.goal?.includes("sk-ant-"), false);
  assert.equal(session.goal?.includes("[REDACTED]"), true);
  assert.equal(broadcastGoal.includes("[REDACTED]"), true);
});

test("a throwing subscriber does not break applyEvent or other subscribers", () => {
  const store = createWorkflowStore();
  let reached = false;
  store.subscribe(() => {
    throw new Error("broken socket");
  });
  store.subscribe(() => {
    reached = true;
  });
  const session = store.applyEvent(toWorkflowEvent("session_started", "s", {}));
  assert.equal(session.id, "s");
  assert.equal(reached, true);
});
