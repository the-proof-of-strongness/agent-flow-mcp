# Attaching Agent Flow to Codex

Agent Flow exposes an MCP server (stdio) and a local flow board served over HTTP
by the same process.

## 1. Build

```bash
npm install
npm run build
```

## 2. Register the MCP server

Add the server to `~/.codex/config.toml`:

```toml
[mcp_servers.agent-flow]
command = "node"
args = ["/absolute/path/to/agent-flow-mcp/dist/index.js"]
```

Generate a ready-to-paste snippet for your environment:

```bash
node dist/index.js --install codex
```

## 3. Open the board

When Codex launches the MCP server, the process also serves the flow board:

```
http://127.0.0.1:4173
```

The board updates live as the agent calls the `flow_*` tools.

## 4. Defensive hook ingestion (optional)

Codex hook schemas vary by version, so a generic ingest endpoint accepts raw
payloads and maps stable fields (session id, cwd, tool name, command, lifecycle):

```bash
echo '{"session_id":"demo","event":"tool_start","tool_name":"shell","command":"ls"}' \
  | agent-flow-hook-relay --target http://127.0.0.1:4173/api/ingest/codex
```

Unknown fields are preserved on the raw event for debugging and never executed.

## Configuration

| Env var | Default | Purpose |
|---------|---------|---------|
| `AGENT_FLOW_HOST` | `127.0.0.1` | Bind address (localhost-only by default) |
| `AGENT_FLOW_PORT` | `4173` | HTTP port |
| `AGENT_FLOW_DATA_DIR` | `~/.agent-flow-mcp` | State + event log directory |
| `AGENT_FLOW_ALLOW_ORIGINS` | localhost origins | Allowed browser origins |
| `AGENT_FLOW_TOKEN` | _(unset)_ | If set, ingest and SSE require this bearer token |
