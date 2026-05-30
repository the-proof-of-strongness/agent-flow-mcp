import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { createPersistence } from "../src/state/persistence.js";
import { createWorkflowStore } from "../src/state/store.js";
import { toWorkflowEvent } from "../src/ingest/schemas.js";

function tempDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), "agent-flow-persist-"));
}

test("persistence writes snapshots and replays state on reload", () => {
  const dir = tempDir();
  const persistence = createPersistence(dir);
  const store = createWorkflowStore({ persistence });

  store.applyEvent(
    toWorkflowEvent("session_started", "s1", { agent: "codex", goal: "Demo" })
  );
  store.applyEvent(
    toWorkflowEvent("plan_replaced", "s1", {
      steps: [{ id: "a", title: "A", status: "in_progress" }]
    })
  );

  // Snapshot + JSONL exist on disk.
  assert.ok(fs.existsSync(path.join(dir, "sessions", "s1.json")));
  const jsonl = fs.readFileSync(path.join(dir, "events", "s1.jsonl"), "utf8");
  assert.equal(jsonl.trim().split("\n").length, 2);

  // A fresh store rebuilt from disk sees the same session.
  const reloaded = createWorkflowStore({ persistence: createPersistence(dir) });
  const initial = createPersistence(dir).loadState();
  const store2 = createWorkflowStore({ initialState: initial });
  const session = store2.getSession("s1");
  assert.equal(session?.goal, "Demo");
  assert.equal(session?.nodes[0].id, "a");
  void reloaded;
});

test("persistence redacts secrets before writing to disk", () => {
  const dir = tempDir();
  const persistence = createPersistence(dir);
  const store = createWorkflowStore({ persistence });

  store.applyEvent(
    toWorkflowEvent("summary_added", "s2", {
      summary: "leaked sk-ant-abcdef0123456789 token"
    })
  );

  const raw = fs.readFileSync(path.join(dir, "events", "s2.jsonl"), "utf8");
  assert.equal(raw.includes("sk-ant-"), false);
  assert.equal(raw.includes("[REDACTED]"), true);
});

test("persistence writes and reads doc bodies, guarding traversal", () => {
  const dir = tempDir();
  const persistence = createPersistence(dir);

  const rel = persistence.writeDoc("s3", "doc1", "# Title\nbody");
  assert.equal(rel, "docs/s3/doc1.md");
  assert.equal(persistence.readDoc("s3", rel), "# Title\nbody");

  // Path traversal is rejected.
  assert.equal(persistence.readDoc("s3", "../../etc/passwd"), undefined);
});
