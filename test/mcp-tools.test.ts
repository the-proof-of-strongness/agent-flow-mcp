import assert from "node:assert/strict";
import test from "node:test";

import { listFlowTools } from "../src/mcp/tools.js";

test("MCP tool catalog includes the required initial flow tools", () => {
  const toolNames = listFlowTools().map((tool) => tool.name).sort();

  assert.deepEqual(toolNames, [
    "flow_add_summary",
    "flow_complete_session",
    "flow_record_doc",
    "flow_record_question",
    "flow_record_test",
    "flow_record_tool_event",
    "flow_set_plan",
    "flow_start_session",
    "flow_update_node"
  ]);
});
