# Agent Flow MCP Server

A local MCP server that attaches to Codex CLI, Claude Code, or similar coding
agents and renders the current agent workflow as a **live web flow chart**.

It collects plan, progress, summary, and status updates from agent hooks or
explicit MCP tool calls, normalizes them into a workflow state model, and streams
updates to a local browser UI over Server-Sent Events (SSE).

## Features

- **MCP tools** — `flow_start_session`, `flow_set_plan`, `flow_update_node`,
  `flow_add_summary`, `flow_record_tool_event`, `flow_record_question`,
  `flow_record_test`, `flow_record_doc`, `flow_complete_session`.
- **MCP resources** — `flow://sessions`, `flow://sessions/{id}`,
  `flow://sessions/{id}/events`.
- **Live flow board** at `http://127.0.0.1:4173` — SVG flow chart, accessible
  status (color + icon + label), active-node pulse, per-node test badge, and a
  read-only document viewer.
- **HTTP ingest + adapters** for Claude Code and (defensive) Codex hooks.
- **Hook relay CLI** that pipes stdin JSON to the ingest endpoint.
- **Local-first & secure** — binds to `127.0.0.1`, validates `Origin`, optional
  bearer token, and redacts known secret shapes before persistence.
- **Durable** — sessions persisted as JSON, events as JSONL under
  `~/.agent-flow-mcp/`.

## Quick start

```bash
npm install
npm run build

# MCP stdio + web board together (default)
node dist/index.js

# Web board only
node dist/index.js --http
```

Open **http://127.0.0.1:4173**.

## Attach an agent

```bash
node dist/index.js --install codex    # Codex MCP config snippet
node dist/index.js --install claude   # Claude Code hook snippet
```

See [`docs/codex-config.md`](docs/codex-config.md) and
[`docs/claude-code-hooks.md`](docs/claude-code-hooks.md).

## Configuration

| Env var | Default | Purpose |
|---------|---------|---------|
| `AGENT_FLOW_HOST` | `127.0.0.1` | Bind address |
| `AGENT_FLOW_PORT` | `4173` | HTTP port |
| `AGENT_FLOW_DATA_DIR` | `~/.agent-flow-mcp` | State + event log directory |
| `AGENT_FLOW_ALLOW_ORIGINS` | localhost origins | Allowed browser origins |
| `AGENT_FLOW_TOKEN` | _(unset)_ | If set, ingest and SSE require this bearer token |

## Development

```bash
npm run build              # tsc
npm test                   # node --test (29 tests)
npm run smoke:mcp:list-tools
```

Full specification: [`docs/agent-flow-mcp-server-spec.md`](docs/agent-flow-mcp-server-spec.md).

## License

MIT — see [LICENSE](LICENSE).
