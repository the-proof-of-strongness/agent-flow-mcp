# Agent Flow MCP Implementation Plan

## User Journeys

1. A local developer starts the server with HTTP enabled and opens the health endpoint to confirm the process is running on localhost.
2. A local agent client starts the MCP stdio server and can discover the Agent Flow tool catalog.
3. An agent records a session plan and status changes, then sees durable state updated through reducer and store behavior.
4. A browser user opens the local flow board and sees the current workflow without using a landing page.

## Acceptance Criteria

- The default HTTP host is `127.0.0.1`, with configurable port and data directory.
- `GET /healthz` returns JSON with `ok: true`, the configured host, and the configured port.
- The MCP server exposes the initial Agent Flow tool names required by the specification.
- State reducer logic can start a session, replace a plan, update a node, and record tests on a node.
- Build and tests pass before expanding into SSE, adapters, and the full UI.

## Initial Verification

- RED: `npm test` fails before production modules exist.
- GREEN: `npm test` passes after minimal modules are implemented.
- Build: `npm run build` compiles all TypeScript.
- Smoke: `node dist/index.js --http --port 0` can serve `GET /healthz`.
