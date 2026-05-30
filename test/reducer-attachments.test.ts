import assert from "node:assert/strict";
import test from "node:test";

import { applyWorkflowEvent, createEmptyState } from "../src/state/reducer.js";

test("reducer records question and doc attachments on a node", () => {
  let state = createEmptyState();
  state = applyWorkflowEvent(state, {
    id: "evt-1",
    sessionId: "session-attachments",
    type: "session_started",
    timestamp: "2026-05-30T00:00:00.000Z",
    payload: {}
  });
  state = applyWorkflowEvent(state, {
    id: "evt-2",
    sessionId: "session-attachments",
    type: "plan_replaced",
    timestamp: "2026-05-30T00:01:00.000Z",
    payload: { steps: [{ id: "node", title: "Node" }] }
  });
  state = applyWorkflowEvent(state, {
    id: "evt-3",
    sessionId: "session-attachments",
    type: "question_recorded",
    timestamp: "2026-05-30T00:02:00.000Z",
    payload: {
      nodeId: "node",
      id: "q1",
      text: "Question?",
      status: "answered",
      answer: "Answer"
    }
  });
  state = applyWorkflowEvent(state, {
    id: "evt-4",
    sessionId: "session-attachments",
    type: "doc_recorded",
    timestamp: "2026-05-30T00:03:00.000Z",
    payload: {
      nodeId: "node",
      id: "doc1",
      title: "Doc",
      content: "# Doc"
    }
  });

  const node = state.sessions["session-attachments"].nodes[0];
  assert.equal(node.questions?.[0].answer, "Answer");
  assert.equal(node.docs?.[0].content, "# Doc");
});
