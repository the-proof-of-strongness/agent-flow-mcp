# Agent Flow MCP Server Specification

## Goal

Build a local MCP server that can be attached to Codex CLI, Claude Code, or similar coding agents and exposes the current agent workflow as a live web flow chart.

The server must collect plan, progress, summary, and status updates from agent hooks or explicit MCP tool calls, normalize them into a workflow state model, and stream updates to a local browser UI over Server-Sent Events (SSE).

## Target Users

- A developer running Codex or Claude Code locally.
- An agent operator who wants to see what is complete, what is in progress, what is blocked, and what remains.
- A future agent implementation task that can consume this document directly as a build spec.

## Non-Goals

- Do not build a remote or hosted service in the first version.
- Do not require cloud authentication.
- Do not depend on a single agent vendor's hook schema.
- Do not infer hidden chain-of-thought. Store only explicit plans, summaries, tool metadata, and lifecycle events.
- Do not edit user code or agent instructions from this server.

## Design Decisions (A/B Merge — 2026-05-30)

This specification is the merge baseline produced after comparing the original
MCP-server spec (**A**) with the "Ralph Flow Visualize" PRD (**B**). Resolved
decisions:

- **Transport (D1): A** — MCP server + HTTP ingest. The agent pushes events; the
  server is not driven by browser/file watching.
- **Scope (D2): A** — visualization/telemetry only. This server does not define or
  run the agent loop.
- **State model (D3): A base + B informational elements** — keep A's event-sourced
  sessions/nodes/edges/events, and add B's informational entities (questions and
  docs) as structured attachments on nodes.
- **Stack (D4): A** — lightweight Node.js/TypeScript service; no Next.js requirement.
- **Storage (D5): A** — `~/.agent-flow-mcp/`.
- **Multi-session (D6): A** — multiple sessions are first-class.
- **Questions (D8): A** — questions are display-only telemetry. The server never
  prompts the user or collects answers; it only renders what the agent reports.
- **Tests (D9): B** — tests are first-class per-node entities with their own status
  and an aggregate badge on the parent node.
- **Accessibility (D10): B** — always pair color with an icon and a text label;
  colorblind-safe; pulse the active node.
- **Entry point (D11): A** — server process + MCP config.
- **Dev process (D12): A** — the implementation workflow in this document is part
  of the spec.

## Product Requirements

### Core Experience

When the local server is running, the user can open a local URL such as `http://127.0.0.1:4173` and see:

- A flow chart of the current agent task.
- The currently active node.
- Completed nodes with short summaries.
- Pending nodes and their expected order.
- Blocked or failed nodes with reason text when available.
- A side panel with session metadata, last event time, and recent updates.

The UI updates live without page refresh while the agent continues working.

### Agent Integration

The server must support two input paths:

1. MCP tools exposed to the agent client.
2. HTTP ingest endpoints that can be called from hooks or shell scripts.

MCP integration is the primary agent-facing API. Hook ingestion is the primary passive telemetry path.

### Client Streaming

The browser client must subscribe to an SSE endpoint and receive normalized workflow events. The stream must replay the current snapshot when the browser first connects, then send incremental updates.

### Local-First Behavior

The default bind address must be `127.0.0.1`. The server must reject non-local origins by default. Any network exposure beyond localhost must require explicit configuration.

## Architecture

Implement one local Node.js/TypeScript service with four layers:

1. **MCP layer**
   - Exposes tools and resources to Codex, Claude Code, and other MCP clients.
   - Supports stdio transport for local agent clients.
   - Optionally supports Streamable HTTP for clients that can attach to an HTTP MCP endpoint.

2. **Ingest layer**
   - Accepts hook events from Codex and Claude Code adapters.
   - Accepts explicit status events from scripts or agent tool calls.
   - Validates every input with Zod schemas.

3. **Workflow state layer**
   - Maintains current sessions, tasks, nodes, edges, status, summaries, and event history.
   - Persists state to local disk so the page can recover after restart.
   - Emits normalized events to subscribers.

4. **Web UI layer**
   - Serves static UI assets.
   - Provides REST snapshot endpoints.
   - Provides SSE event stream endpoints.

## Recommended Package Shape

```text
agent-flow-mcp/
  package.json
  tsconfig.json
  src/
    index.ts
    config.ts
    mcp/
      server.ts
      tools.ts
      resources.ts
      stdio.ts
      http.ts
    ingest/
      http.ts
      codex-adapter.ts
      claude-adapter.ts
      schemas.ts
    state/
      store.ts
      reducer.ts
      persistence.ts
      events.ts
    web/
      server.ts
      sse.ts
      static/
        index.html
        app.ts
        styles.css
    cli/
      hook-relay.ts
      install-snippets.ts
  docs/
    codex-config.md
    claude-code-hooks.md
```

## Data Model

### WorkflowSession

```ts
type WorkflowSession = {
  id: string;
  agent: "codex" | "claude-code" | "unknown";
  cwd?: string;
  goal?: string;
  createdAt: string;
  updatedAt: string;
  status: "idle" | "running" | "blocked" | "failed" | "complete";
  activeNodeId?: string;
  nodes: WorkflowNode[];
  edges: WorkflowEdge[];
  events: WorkflowEvent[];
};
```

### WorkflowNode

```ts
type WorkflowNode = {
  id: string;
  title: string;
  kind: "goal" | "plan" | "task" | "tool" | "verification" | "summary";
  status: "pending" | "in_progress" | "blocked" | "failed" | "complete" | "skipped";
  summary?: string;
  details?: string;
  startedAt?: string;
  completedAt?: string;
  updatedAt: string;
  order: number;
  source: {
    type: "mcp-tool" | "hook" | "http-ingest" | "derived";
    eventName?: string;
    toolName?: string;
  };
  // Informational attachments (D3 + D9). Reported by the agent as telemetry and
  // rendered as sub-nodes. The server stores and displays them; it never collects
  // input from the user.
  questions?: WorkflowQuestion[];
  tests?: WorkflowTest[];
  docs?: WorkflowDocRef[];
};
```

### WorkflowQuestion

Informational only (D8 = A). The agent may report an answer it already obtained
elsewhere; this server never prompts for or collects answers.

```ts
type WorkflowQuestion = {
  id: string;
  text: string;
  status: "open" | "answered" | "dismissed";
  answer?: string;
  answeredAt?: string;
  updatedAt: string;
};
```

### WorkflowTest

First-class per-node entity (D9). Drives the per-node test status badge.

```ts
type WorkflowTest = {
  id: string;
  name: string;
  status: "not_run" | "running" | "pass" | "fail" | "blocked" | "skipped";
  message?: string;
  lastRunAt?: string;
  updatedAt: string;
};
```

### WorkflowDocRef

Reference to an informational document body (D3). The body is stored under the
data dir (see Persistence) or, for small notes, inline in `content`.

```ts
type WorkflowDocRef = {
  id: string;
  title: string;
  path?: string;     // relative to the data dir, e.g. docs/{sessionId}/{docId}.md
  content?: string;  // optional inline body for small documents
  updatedAt: string;
};
```

### WorkflowEdge

```ts
type WorkflowEdge = {
  id: string;
  from: string;
  to: string;
  label?: string;
  kind: "sequence" | "dependency" | "branch" | "retry";
};
```

### WorkflowEvent

```ts
type WorkflowEvent = {
  id: string;
  sessionId: string;
  type:
    | "session_started"
    | "goal_updated"
    | "plan_replaced"
    | "node_started"
    | "node_updated"
    | "node_completed"
    | "node_blocked"
    | "tool_started"
    | "tool_completed"
    | "summary_added"
    | "verification_added"
    | "question_recorded"
    | "test_recorded"
    | "doc_recorded"
    | "session_completed"
    | "session_failed";
  timestamp: string;
  payload: Record<string, unknown>;
  raw?: unknown;
};
```

## MCP Surface

### Tools

#### `flow_start_session`

Starts or resumes a workflow session.

Input:

```ts
{
  sessionId?: string;
  agent?: "codex" | "claude-code" | "unknown";
  cwd?: string;
  goal?: string;
}
```

Output:

```ts
{
  sessionId: string;
  webUrl: string;
}
```

#### `flow_set_plan`

Replaces the visible plan for a session and creates or updates flow nodes.

Input:

```ts
{
  sessionId: string;
  goal?: string;
  steps: Array<{
    id?: string;
    title: string;
    summary?: string;
    status?: "pending" | "in_progress" | "blocked" | "failed" | "complete" | "skipped";
    dependsOn?: string[];
  }>;
}
```

#### `flow_update_node`

Updates one node status, summary, or details.

Input:

```ts
{
  sessionId: string;
  nodeId: string;
  status?: "pending" | "in_progress" | "blocked" | "failed" | "complete" | "skipped";
  summary?: string;
  details?: string;
}
```

#### `flow_add_summary`

Adds a concise summary of completed work.

Input:

```ts
{
  sessionId: string;
  nodeId?: string;
  summary: string;
}
```

#### `flow_record_tool_event`

Records a tool call or hook-derived tool event.

Input:

```ts
{
  sessionId: string;
  toolName: string;
  phase: "started" | "completed" | "failed";
  title?: string;
  summary?: string;
  metadata?: Record<string, unknown>;
}
```

#### `flow_record_question`

Records or updates an informational question attached to a node (D3). Display-only
telemetry: the server stores and renders it but never prompts the user (D8).

Input:

```ts
{
  sessionId: string;
  nodeId: string;
  id?: string;
  text: string;
  status?: "open" | "answered" | "dismissed";
  answer?: string;
  answeredAt?: string;
}
```

#### `flow_record_test`

Records or updates a test attached to a node (D9). Drives the per-node test badge.

Input:

```ts
{
  sessionId: string;
  nodeId: string;
  id?: string;
  name: string;
  status: "not_run" | "running" | "pass" | "fail" | "blocked" | "skipped";
  message?: string;
  lastRunAt?: string;
}
```

#### `flow_record_doc`

Records or updates an informational document reference attached to a node (D3).
The body may be provided inline or written to the data dir as `docs/{sessionId}/{docId}.md`.

Input:

```ts
{
  sessionId: string;
  nodeId: string;
  id?: string;
  title: string;
  path?: string;
  content?: string;
}
```

#### `flow_complete_session`

Marks the session complete or failed.

Input:

```ts
{
  sessionId: string;
  status: "complete" | "failed" | "blocked";
  summary?: string;
}
```

### Resources

#### `flow://sessions`

Returns a list of known sessions.

#### `flow://sessions/{sessionId}`

Returns the normalized current state for one session.

#### `flow://sessions/{sessionId}/events`

Returns recent event history for one session.

## HTTP API

### `GET /`

Serves the flow chart UI.

### `GET /api/sessions`

Returns all sessions.

### `GET /api/sessions/:id`

Returns one session snapshot.

### `POST /api/ingest`

Accepts normalized workflow events.

### `POST /api/ingest/codex`

Accepts Codex hook or extension payloads. The first implementation may store unknown Codex payloads as raw events and map only stable fields such as session id, working directory, tool name, command, and lifecycle event.

### `POST /api/ingest/claude`

Accepts Claude Code hook payloads. Map known lifecycle events such as `SessionStart`, `UserPromptSubmit`, `PreToolUse`, `PostToolUse`, `PostToolUseFailure`, `Stop`, `StopFailure`, `SubagentStart`, `SubagentStop`, `TaskCreated`, and `TaskCompleted`.

### `GET /api/events`

SSE endpoint for all sessions.

### `GET /api/sessions/:id/events`

SSE endpoint for a single session.

SSE message format:

```text
event: snapshot
data: {"session":{...}}

event: workflow_event
data: {"event":{...},"session":{...}}
```

## Hook Adapter Requirements

### Claude Code

Claude Code hooks can be configured as command hooks or HTTP hooks. Prefer HTTP hooks when available because the server can receive the event directly. Support command hooks by providing a relay CLI:

```bash
agent-flow-hook-relay --target http://127.0.0.1:4173/api/ingest/claude
```

The relay must read JSON from stdin and POST it to the local server.

### Codex

Codex MCP configuration must support adding a local MCP server through `~/.codex/config.toml` or the Codex MCP CLI. Because Codex hook support and schemas may vary by version, implement a defensive Codex adapter:

- Accept generic JSON payloads.
- Preserve raw event payloads for debugging.
- Map only stable fields that are present.
- Allow explicit agent tool calls to set plan and progress when hook data is insufficient.

## UI Requirements

Use a lightweight browser UI. Recommended implementation:

- Vite or a minimal static TypeScript build.
- SVG-based flow chart or React Flow if React is already chosen.

### Accessibility (D10)

Always convey status with **color + icon + text label together**, never color
alone, so the board stays readable for colorblind users. The active node uses a
subtle pulse animation.

#### Node status

| Status | Icon | Color | Label |
|--------|------|-------|-------|
| pending | ⚪ | muted gray | Pending |
| in_progress | 🔵 | blue (pulse) | In progress |
| blocked | 🟠 | amber | Blocked |
| complete | 🟢 ✓ | green | Done |
| failed | 🔴 ✕ | red | Failed |
| skipped | ⚫ | gray (dashed) | Skipped |

#### Test status (D9)

| Status | Icon | Color | Label |
|--------|------|-------|-------|
| not_run | ⚪ | gray | Not run |
| running | 🔄 | blue (spinner) | Running |
| pass | ✅ | green | Pass |
| fail | ❌ | red | Fail |
| blocked | 🟠 | amber | Blocked |
| skipped | ➖ | gray | Skipped |

#### Node-type glyphs

| Type | Glyph | Notes |
|------|-------|-------|
| task / step | ▢ | main box |
| question | ❓ | amber outline emphasis while `open` |
| test | 🧪 | |
| doc | 📜 | opens read-only markdown viewer |

### Test aggregate badge (D9)

Each node with tests shows an always-visible roll-up badge such as
`✅ 2 / ❌ 1 / ⚪ 1` so per-node test status is readable at a glance.

The first screen must be the actual flow board, not a landing page.

Required UI regions:

- Header: session selector, status, last update time.
- Main canvas: nodes and edges, with attached question/test/doc sub-nodes and the
  per-node test aggregate badge.
- Right panel: selected node details — questions and answers, test results and
  messages, and the document list.
- Document viewer: clicking a 📜 node renders the referenced markdown read-only and
  refreshes live as the agent updates it.
- Bottom or side event list: recent events, compact and scrollable.

## Persistence

Persist state under a configurable directory:

```text
~/.agent-flow-mcp/
  config.json
  sessions/
    {sessionId}.json
  events/
    {sessionId}.jsonl
  docs/
    {sessionId}/
      {docId}.md
```

Document bodies referenced by `WorkflowDocRef.path` are stored under `docs/{sessionId}/`.
Small documents may instead be kept inline in `WorkflowDocRef.content`.

Every accepted event must be appended to JSONL before or immediately after applying it to in-memory state. On restart, rebuild the latest session state from snapshots or event logs.

## Configuration

Environment variables:

```text
AGENT_FLOW_HOST=127.0.0.1
AGENT_FLOW_PORT=4173
AGENT_FLOW_DATA_DIR=~/.agent-flow-mcp
AGENT_FLOW_ALLOW_ORIGINS=http://127.0.0.1:4173,http://localhost:4173
AGENT_FLOW_TOKEN=
```

If `AGENT_FLOW_TOKEN` is set, all ingest and SSE endpoints must require authentication. For localhost-only development, tokenless mode is acceptable.

## Security Requirements

- Bind to `127.0.0.1` by default.
- Validate `Origin` on browser and HTTP requests.
- Never execute commands from incoming events.
- Never render raw HTML from event payloads.
- Redact common secrets from event details before persistence:
  - `OPENAI_API_KEY`
  - `ANTHROPIC_API_KEY`
  - `GITHUB_TOKEN`
  - values matching common bearer-token patterns
- Keep raw payload storage configurable and disable it by default if sensitive environments are expected.

## Implementation Workflow Requirements

This project is intended for Ralphthon-style development. Any agent that implements this specification must treat the workflow below as part of the spec, not as optional local guidance.

### Goal Execution Mode

- Execute implementation through team mode, native subagents, or equivalent parallel work lanes whenever independent subtasks exist.
- If the runtime does not provide an actual `team` or `ralph` command, emulate the same process manually: split the work, run independent tasks in parallel where possible, integrate, verify, review, and iterate.
- Start each implementation run by stating the target result, success criteria, constraints, validation evidence required, and stop condition.
- Use context deliberately: keep each agent or work lane scoped to its ownership area and summarize results instead of sharing unrelated full-context dumps.

### TDD Before Production Code

Before editing production code, set up tests for the intended behavior.

Required sequence:

1. Write user journeys and acceptance criteria.
2. Add tests first: unit tests for reducers/schemas/utilities, integration tests for MCP/HTTP/SSE behavior, and UI smoke/E2E tests for the browser flow board.
3. Run the relevant tests and confirm a valid RED state for the intended missing behavior or bug.
4. Implement the smallest production change that makes the tests pass.
5. Rerun the same tests and confirm GREEN.
6. Refactor only after GREEN, then rerun the affected tests.
7. Run build, lint/typecheck if present, and at least one local smoke test before completion.

Coverage target:

- New core logic should target at least 80% test coverage.
- If the chosen project setup has no coverage tooling, explicitly cover core success paths, failure paths, edge cases, and adapter fallback behavior.
- If a test cannot run in the environment, document why and provide the next-best verification evidence.

### Recommended Parallel Work Lanes

Use separate agents or clearly separated work lanes for:

- Requirements/test planning
- State model, reducer, and persistence
- MCP tools/resources
- HTTP ingest and adapter mapping
- SSE streaming
- Web flow chart UI
- Hook relay CLI and install snippets
- Security review
- Test review and verification

Shared files must have one editor/owner at a time. Other lanes should provide review notes or work in separate modules to avoid merge conflicts.

### Specialist Review Gates

Before declaring completion, run review passes appropriate to the changed surface:

- Architecture review: module boundaries, transport separation, state model durability, and unnecessary abstraction.
- Test review: RED/GREEN evidence, meaningful regression coverage, missing edge cases, and smoke test quality.
- Security review: localhost binding, origin checks, OAuth/token handling, secret redaction, raw payload handling, and absence of command execution from incoming events.
- UX review: first-screen flow board usability, status clarity, selected-node details, event list readability, and responsive behavior.
- Code quality review: naming, duplication, dead code, dependency discipline, and consistency with existing patterns.

Small changes may combine these reviews in one reviewer pass. Broad changes should use independent reviewers or subagents.

### Ralph Loop Completion Rule

Use a Ralph-style loop until the result is verified:

1. Claim the specific behavior or artifact that is complete.
2. Verify it with the smallest test, build, typecheck, lint, browser smoke, or MCP/tool smoke that can prove the claim.
3. Review the result for blockers, regressions, missing tests, security gaps, and UX defects.
4. Fix the smallest failing surface.
5. Repeat until all blockers are resolved.

Do not stop at implementation-only completion. Completion requires working behavior, passing relevant tests, no known errors, collected verification evidence, and an explicit note for any residual risk.

## Implementation Milestones

### Milestone 1: Local Server Skeleton

- TypeScript package with build and dev scripts.
- MCP stdio server starts successfully.
- HTTP server binds to localhost.
- Health endpoint returns status.

Acceptance:

- `npm run build` succeeds.
- `node dist/index.js --http` serves `GET /healthz`.
- MCP client can list tools.

### Milestone 2: Workflow State and MCP Tools

- Implement schemas, reducer, in-memory store, and JSON persistence.
- Implement MCP tools and resources, including the informational `flow_record_question`,
  `flow_record_test`, and `flow_record_doc` tools.

Acceptance:

- Calling `flow_start_session`, `flow_set_plan`, and `flow_update_node` updates stored state.
- Calling `flow_record_test` updates the node's tests and the derived aggregate counts.
- `flow://sessions/{sessionId}` returns the expected snapshot, including node questions,
  tests, and docs.

### Milestone 3: SSE and Web UI

- Implement SSE event stream.
- Implement flow chart UI.
- Browser receives snapshot and incremental events.

Acceptance:

- Opening `http://127.0.0.1:4173` shows a flow chart.
- Updating a node through MCP or HTTP changes the UI without refresh.

### Milestone 4: Hook Relay and Adapters

- Implement generic relay CLI.
- Implement Claude Code adapter.
- Implement defensive Codex adapter.

Acceptance:

- Piping a sample Claude hook payload into the relay updates the UI.
- Posting a generic Codex-like hook payload creates a raw event and any mappable workflow update.

### Milestone 5: Install Snippets and Documentation

- Generate copy-paste snippets for Codex MCP config.
- Generate copy-paste snippets for Claude Code hook config.
- Document startup and verification.

Acceptance:

- A user can install locally, start the server, attach one agent client, and see a test plan render in the browser.

## Test Plan

### Unit Tests

- Zod validation accepts valid tool inputs and rejects invalid inputs.
- Reducer transitions statuses correctly.
- Reducer upserts questions, tests, and docs onto the right node by id.
- Per-node test aggregate counts derive correctly from `node.tests`.
- Secret redaction removes known token shapes.
- Adapter mapping handles missing fields safely.

### Integration Tests

- Start server on a random local port.
- POST normalized ingest event and verify snapshot.
- Connect SSE client and verify snapshot plus update event.
- Invoke MCP tools through the SDK test client if available.

### UI Smoke Test

- Start server.
- Open browser to local UI.
- Inject a three-step plan.
- Verify:
  - three nodes render,
  - one node can become `in_progress` (with the pulse animation),
  - one node can become `complete`,
  - recording a test on a node updates its `✅ / ❌ / ⚪` aggregate badge,
  - a 📜 doc node opens the read-only markdown viewer,
  - event list updates.

## Example Implementation Prompt

Use this prompt with Codex or Claude Code:

```text
Implement the local Agent Flow MCP Server described in docs/agent-flow-mcp-server-spec.md.

Constraints:
- Use Node.js and TypeScript.
- Use @modelcontextprotocol/sdk and Zod.
- Default to localhost-only HTTP.
- Expose MCP tools for session start, plan set, node update, summary add, tool event record, and session completion.
- Serve a browser UI at http://127.0.0.1:4173 showing a live flow chart.
- Stream UI updates over SSE.
- Include a hook relay CLI that reads JSON from stdin and posts to the ingest endpoint.
- Persist sessions locally as JSON and events as JSONL.
- Add tests for state reducer, schemas, redaction, ingest endpoint, and SSE.
- Use team mode, native subagents, or equivalent parallel work lanes for independent subtasks.
- Follow TDD: write tests first, confirm RED, implement, confirm GREEN, then refactor.
- Run architecture, test, security, UX, and code quality review gates before completion.
- Use a Ralph-style claim -> verify -> review -> fix loop until there are no blockers or known errors.

Verify with build, tests, and a local UI smoke check.
```

## Reference Notes

- MCP currently defines stdio and Streamable HTTP as standard transports. Streamable HTTP can use SSE for server-to-client streaming, and local servers should bind to localhost and validate origins.
- Claude Code hooks provide lifecycle events for session start/end, user prompt submission, tool use, subagents, task creation/completion, stop/failure, compaction, and related events. These are suitable telemetry sources for the first full hook adapter.
- Codex can connect to MCP servers through MCP configuration. Codex hook details are treated as version-dependent, so this spec requires a defensive adapter plus explicit MCP tools as a reliable fallback.
