import fs from "node:fs";
import path from "node:path";

import { redactSecrets } from "./redaction.js";
import { createEmptyState } from "./reducer.js";
import type { WorkflowEvent, WorkflowSession, WorkflowState } from "./types.js";

// Local-disk persistence layout (see spec "Persistence"):
//
//   {dataDir}/
//     sessions/{sessionId}.json   latest redacted snapshot
//     events/{sessionId}.jsonl    append-only redacted event log
//     docs/{sessionId}/{docId}.md document bodies
//
// Every accepted event is appended to JSONL and the session snapshot rewritten,
// so state can be rebuilt from snapshots after a restart. Secrets are redacted
// before anything touches disk.

export type Persistence = {
  readonly dataDir: string;
  loadState(): WorkflowState;
  persist(event: WorkflowEvent, session: WorkflowSession): void;
  writeDoc(sessionId: string, docId: string, content: string): string;
  readDoc(sessionId: string, relativePath: string): string | undefined;
};

const SAFE_ID = /^[A-Za-z0-9_.-]{1,128}$/;

// Identifiers (sessionId/docId) flow in from untrusted ingest payloads and are
// used to build filesystem paths. Reject anything that is not a plain id so a
// crafted value like "../etc" or "..%2Fetc" cannot escape the data dir.
export function isSafeId(id: string): boolean {
  return SAFE_ID.test(id) && !id.includes("..");
}

function assertSafeId(id: string, field: string): void {
  if (!isSafeId(id)) {
    throw new Error(`Unsafe ${field}: ${id}`);
  }
}

export function createPersistence(dataDir: string): Persistence {
  const sessionsDir = path.join(dataDir, "sessions");
  const eventsDir = path.join(dataDir, "events");
  const docsDir = path.join(dataDir, "docs");

  function ensureDirs(): void {
    fs.mkdirSync(sessionsDir, { recursive: true });
    fs.mkdirSync(eventsDir, { recursive: true });
    fs.mkdirSync(docsDir, { recursive: true });
  }

  ensureDirs();

  return {
    dataDir,

    loadState(): WorkflowState {
      if (!fs.existsSync(sessionsDir)) {
        return createEmptyState();
      }

      const state = createEmptyState();
      for (const file of fs.readdirSync(sessionsDir)) {
        if (!file.endsWith(".json")) {
          continue;
        }
        try {
          const raw = fs.readFileSync(path.join(sessionsDir, file), "utf8");
          const session = JSON.parse(raw) as WorkflowSession;
          if (session && typeof session.id === "string") {
            state.sessions[session.id] = session;
          }
        } catch {
          // Skip corrupt snapshot files; a later event will rewrite them.
        }
      }
      return state;
    },

    persist(event: WorkflowEvent, session: WorkflowSession): void {
      assertSafeId(event.sessionId, "sessionId");
      assertSafeId(session.id, "sessionId");
      const safeEvent = redactSecrets(event);
      const safeSession = redactSecrets(session);

      fs.appendFileSync(
        path.join(eventsDir, `${event.sessionId}.jsonl`),
        `${JSON.stringify(safeEvent)}\n`,
        "utf8"
      );
      fs.writeFileSync(
        path.join(sessionsDir, `${session.id}.json`),
        JSON.stringify(safeSession, null, 2),
        "utf8"
      );
    },

    writeDoc(sessionId: string, docId: string, content: string): string {
      assertSafeId(sessionId, "sessionId");
      assertSafeId(docId, "docId");
      const sessionDocsDir = path.join(docsDir, sessionId);
      fs.mkdirSync(sessionDocsDir, { recursive: true });
      const fileName = `${docId}.md`;
      fs.writeFileSync(
        path.join(sessionDocsDir, fileName),
        redactSecrets(content),
        "utf8"
      );
      return path.posix.join("docs", sessionId, fileName);
    },

    readDoc(sessionId: string, relativePath: string): string | undefined {
      // Guard against path traversal: only allow reads inside docs/{sessionId}.
      const sessionDocsDir = path.join(docsDir, sessionId);
      const resolved = path.resolve(dataDir, relativePath);
      if (!resolved.startsWith(path.resolve(sessionDocsDir) + path.sep)) {
        return undefined;
      }
      try {
        return fs.readFileSync(resolved, "utf8");
      } catch {
        return undefined;
      }
    }
  };
}
