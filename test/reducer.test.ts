import assert from "node:assert/strict";
import test from "node:test";

import { applyWorkflowEvent, createEmptyState } from "../src/state/reducer.js";

test("reducer starts a session and replaces the visible plan", () => {
  let state = createEmptyState();

  state = applyWorkflowEvent(state, {
    id: "evt-1",
    sessionId: "session-1",
    type: "session_started",
    timestamp: "2026-05-30T00:00:00.000Z",
    payload: {
      agent: "codex",
      cwd: "/tmp/project",
      goal: "Ship Agent Flow"
    }
  });

  state = applyWorkflowEvent(state, {
    id: "evt-2",
    sessionId: "session-1",
    type: "plan_replaced",
    timestamp: "2026-05-30T00:01:00.000Z",
    payload: {
      steps: [
        { id: "one", title: "Skeleton", status: "in_progress" },
        { id: "two", title: "State", dependsOn: ["one"] }
      ]
    }
  });

  const session = state.sessions["session-1"];
  assert.equal(session.status, "running");
  assert.equal(session.activeNodeId, "one");
  assert.equal(session.nodes.length, 2);
  assert.deepEqual(session.edges, [
    {
      id: "one->two",
      from: "one",
      to: "two",
      kind: "dependency"
    }
  ]);
});

test("reducer updates nodes and records test attachments", () => {
  let state = createEmptyState();

  state = applyWorkflowEvent(state, {
    id: "evt-1",
    sessionId: "session-1",
    type: "session_started",
    timestamp: "2026-05-30T00:00:00.000Z",
    payload: {}
  });
  state = applyWorkflowEvent(state, {
    id: "evt-2",
    sessionId: "session-1",
    type: "plan_replaced",
    timestamp: "2026-05-30T00:01:00.000Z",
    payload: {
      steps: [{ id: "verify", title: "Verify", status: "pending" }]
    }
  });
  state = applyWorkflowEvent(state, {
    id: "evt-3",
    sessionId: "session-1",
    type: "node_updated",
    timestamp: "2026-05-30T00:02:00.000Z",
    payload: {
      nodeId: "verify",
      status: "complete",
      summary: "Build passed"
    }
  });
  state = applyWorkflowEvent(state, {
    id: "evt-4",
    sessionId: "session-1",
    type: "test_recorded",
    timestamp: "2026-05-30T00:03:00.000Z",
    payload: {
      nodeId: "verify",
      id: "unit",
      name: "unit tests",
      status: "pass",
      message: "ok"
    }
  });

  const node = state.sessions["session-1"].nodes[0];
  assert.equal(node.status, "complete");
  assert.equal(node.summary, "Build passed");
  assert.deepEqual(node.tests, [
    {
      id: "unit",
      name: "unit tests",
      status: "pass",
      message: "ok",
      updatedAt: "2026-05-30T00:03:00.000Z"
    }
  ]);
});
